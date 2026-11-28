package controlplane

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	agentv1 "byrgi/gen/agent/v1"
	"byrgi/internal/jobs"
	"byrgi/internal/spec"
)

// ModelPort is the port vLLM listens on inside its container.
const ModelPort = 8000

type deploymentRow struct {
	ServiceID, ServiceName, Driver, EnvID, EnvName, ProjectSlug string
	Spec                                                        []byte
}

// buildCommand turns a queued job into the message sent to the agent,
// resolving secret references into plaintext at the last possible moment.
func (s *Service) buildCommand(ctx context.Context, job *jobs.Job) (*agentv1.ControlMessage, error) {
	if job.Kind == jobs.KindPurgeCache {
		var p struct {
			Repo   string `json:"repo"`
			Commit string `json:"commit"`
		}
		if err := jsonUnmarshal(job.Payload, &p); err != nil {
			return nil, err
		}
		return &agentv1.ControlMessage{Msg: &agentv1.ControlMessage_PurgeCache{PurgeCache: &agentv1.PurgeCacheCommand{
			JobId: job.ID, Repo: p.Repo, Commit: p.Commit,
		}}}, nil
	}
	if job.Kind == jobs.KindStop {
		return &agentv1.ControlMessage{Msg: &agentv1.ControlMessage_Stop{Stop: &agentv1.StopCommand{
			JobId: job.ID, DeploymentId: job.DeploymentID,
		}}}, nil
	}

	var d deploymentRow
	err := s.DB.QueryRow(ctx, `
		SELECT s.id, s.name, s.driver, e.id, e.name, p.slug, r.spec
		FROM deployments d
		JOIN releases r ON r.id = d.release_id
		JOIN services s ON s.id = d.service_id
		JOIN environments e ON e.id = s.environment_id
		JOIN projects p ON p.id = e.project_id
		WHERE d.id = $1`, job.DeploymentID).
		Scan(&d.ServiceID, &d.ServiceName, &d.Driver, &d.EnvID, &d.EnvName, &d.ProjectSlug, &d.Spec)
	if err != nil {
		return nil, fmt.Errorf("load deployment: %w", err)
	}

	// The deployment that is currently serving; the agent replaces it only
	// after the new one is healthy.
	var prev string
	err = s.DB.QueryRow(ctx, `
		SELECT id FROM deployments
		WHERE service_id = $1 AND id <> $2 AND phase = 'running'
		ORDER BY created_at DESC LIMIT 1`, d.ServiceID, job.DeploymentID).Scan(&prev)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	cmd := &agentv1.DeployCommand{
		JobId: job.ID, DeploymentId: job.DeploymentID, ServiceId: d.ServiceID,
		ServiceName: d.ServiceName, ProjectSlug: d.ProjectSlug, Environment: d.EnvName,
		PreviousDeploymentId: prev,
	}

	switch d.Driver {
	case "app":
		var a spec.App
		if err := jsonUnmarshal(d.Spec, &a); err != nil {
			return nil, err
		}
		env := map[string]string{}
		for k, v := range a.Env {
			env[k] = v
		}
		for envVar, secretName := range a.Secrets {
			v, err := s.secret(ctx, d.EnvID, secretName)
			if err != nil {
				return nil, err
			}
			env[envVar] = v
		}
		for _, m := range a.Models {
			if err := s.injectModel(ctx, d.EnvID, m, env); err != nil {
				return nil, err
			}
		}
		app := &agentv1.AppSpec{Image: a.Image, Port: int32(a.Port), Domain: a.Domain, Env: env, Command: a.Command}
		for _, v := range a.Volumes {
			app.Volumes = append(app.Volumes, &agentv1.VolumeMount{Name: v.Name, Target: v.Target})
		}
		cmd.Spec = &agentv1.DeployCommand_App{App: app}

	case "model.vllm":
		var v spec.VLLM
		if err := jsonUnmarshal(d.Spec, &v); err != nil {
			return nil, err
		}
		key, err := s.secret(ctx, d.EnvID, v.APIKeySecret)
		if err != nil {
			return nil, err
		}
		var hfToken string
		if v.HFTokenSecret != "" {
			if hfToken, err = s.secret(ctx, d.EnvID, v.HFTokenSecret); err != nil {
				return nil, err
			}
		}
		vs := &agentv1.VllmSpec{
			HfRepo: v.HFRepo, Revision: v.Revision, GpuCount: int32(v.GPUCount), Image: v.Image,
			ServedModelName: v.ServedModelName, Domain: v.Domain, ApiKey: key, HfToken: hfToken,
			MaxModelLen: int32(v.MaxModelLen), GpuMemoryUtilization: v.GPUMemoryUtilization,
			ExtraArgs: v.ExtraArgs, Cpu: v.CPU,
			Source: v.Source, HfEndpoint: v.HFEndpoint, LocalPath: v.LocalPath,
		}
		if v.S3 != nil {
			vs.S3 = &agentv1.S3Source{Url: v.S3.URL, Endpoint: v.S3.Endpoint, Region: v.S3.Region}
			if v.S3.AccessKeySecret != "" {
				if vs.S3.AccessKey, err = s.secret(ctx, d.EnvID, v.S3.AccessKeySecret); err != nil {
					return nil, err
				}
				if vs.S3.SecretKey, err = s.secret(ctx, d.EnvID, v.S3.SecretKeySecret); err != nil {
					return nil, err
				}
			}
		}
		cmd.Spec = &agentv1.DeployCommand_Vllm{Vllm: vs}

	case "mcp.gateway":
		var g spec.MCPGateway
		if err := jsonUnmarshal(d.Spec, &g); err != nil {
			return nil, err
		}
		token, err := s.secret(ctx, d.EnvID, g.APIKeySecret)
		if err != nil {
			return nil, err
		}
		gw := &agentv1.McpGatewaySpec{Image: g.Image, AuthToken: token, BlockNetwork: g.BlockNetwork, Secrets: map[string]string{}}
		for _, srv := range g.Servers {
			gw.Servers = append(gw.Servers, &agentv1.McpServer{Name: srv.Name, Tools: srv.Tools, Config: srv.Config})
			for catalogName, secretName := range srv.Secrets {
				v, err := s.secret(ctx, d.EnvID, secretName)
				if err != nil {
					return nil, fmt.Errorf("MCP server %s: %w", srv.Name, err)
				}
				gw.Secrets[catalogName] = v
			}
		}
		cmd.Spec = &agentv1.DeployCommand_McpGateway{McpGateway: gw}

	case "agent.cagent":
		var ag spec.Agent
		if err := jsonUnmarshal(d.Spec, &ag); err != nil {
			return nil, err
		}
		token, err := s.secret(ctx, d.EnvID, ag.APIKeySecret)
		if err != nil {
			return nil, err
		}
		model, err := s.modelSpec(ctx, d.EnvID, ag.Model)
		if err != nil {
			return nil, err
		}
		modelKey, err := s.secret(ctx, d.EnvID, model.APIKeySecret)
		if err != nil {
			return nil, err
		}
		wiring := spec.AgentWiring{ModelBaseURL: fmt.Sprintf("http://%s:%d/v1", ag.Model, ModelPort), ModelName: model.ServedModelName}
		env := map[string]string{spec.AgentModelKeyEnv: modelKey}
		if ag.MCP != "" {
			var raw []byte
			err := s.DB.QueryRow(ctx, `
				SELECT r.spec FROM services s JOIN releases r ON r.service_id = s.id
				WHERE s.environment_id = $1 AND s.name = $2 AND s.kind = 'mcp'
				ORDER BY r.version DESC LIMIT 1`, d.EnvID, ag.MCP).Scan(&raw)
			if err != nil {
				return nil, fmt.Errorf("MCP gateway %q not found in this environment", ag.MCP)
			}
			var g spec.MCPGateway
			if err := jsonUnmarshal(raw, &g); err != nil {
				return nil, err
			}
			if env[spec.AgentMCPTokenEnv], err = s.secret(ctx, d.EnvID, g.APIKeySecret); err != nil {
				return nil, err
			}
			wiring.MCPURL = fmt.Sprintf("http://%s:%d/mcp", ag.MCP, spec.MCPGatewayPort)
		}
		config, err := ag.RenderConfig(wiring)
		if err != nil {
			return nil, err
		}
		cmd.Spec = &agentv1.DeployCommand_Cagent{Cagent: &agentv1.CagentSpec{
			Image: ag.Image, Config: string(config), Env: env, AuthToken: token, Domain: ag.Domain,
		}}

	default:
		return nil, fmt.Errorf("unsupported driver %q", d.Driver)
	}
	return &agentv1.ControlMessage{Msg: &agentv1.ControlMessage_Deploy{Deploy: cmd}}, nil
}

// modelSpec loads the latest spec of a model service in the environment.
func (s *Service) modelSpec(ctx context.Context, envID, name string) (*spec.VLLM, error) {
	var raw []byte
	err := s.DB.QueryRow(ctx, `
		SELECT r.spec FROM services s
		JOIN releases r ON r.service_id = s.id
		WHERE s.environment_id = $1 AND s.name = $2 AND s.kind = 'model'
		ORDER BY r.version DESC LIMIT 1`, envID, name).Scan(&raw)
	if err != nil {
		return nil, fmt.Errorf("model service %q not found in this environment", name)
	}
	var v spec.VLLM
	if err := jsonUnmarshal(raw, &v); err != nil {
		return nil, err
	}
	return &v, nil
}

// injectModel adds <NAME>_BASE_URL, <NAME>_API_KEY and <NAME>_MODEL for a
// model service in the same environment (reached over the project network).
func (s *Service) injectModel(ctx context.Context, envID, name string, env map[string]string) error {
	v, err := s.modelSpec(ctx, envID, name)
	if err != nil {
		return err
	}
	key, err := s.secret(ctx, envID, v.APIKeySecret)
	if err != nil {
		return err
	}
	prefix := strings.ToUpper(strings.ReplaceAll(name, "-", "_"))
	env[prefix+"_BASE_URL"] = fmt.Sprintf("http://%s:%d/v1", name, ModelPort)
	env[prefix+"_API_KEY"] = key
	env[prefix+"_MODEL"] = v.ServedModelName
	return nil
}

func (s *Service) secret(ctx context.Context, envID, name string) (string, error) {
	var ct []byte
	if err := s.DB.QueryRow(ctx, `SELECT ciphertext FROM secrets WHERE environment_id = $1 AND name = $2`, envID, name).Scan(&ct); err != nil {
		return "", fmt.Errorf("secret %s is not set", name)
	}
	pt, err := s.Box.Open(ct, []byte(envID+"/"+name))
	if err != nil {
		return "", fmt.Errorf("decrypt secret %s: %w", name, err)
	}
	return string(pt), nil
}
