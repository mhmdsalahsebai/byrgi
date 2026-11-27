// Package agent is the node agent: it joins the control plane once, then
// keeps an outbound mTLS gRPC stream open and executes deploy/stop commands.
package agent

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"byrgi/internal/pki"
)

// Config is persisted in the config dir after joining.
type Config struct {
	URL      string `json:"url"` // agent endpoint, e.g. https://cp.example.com:8443
	ServerID string `json:"server_id"`
	Name     string `json:"name"`
}

const (
	configFile = "agent.json"
	certFile   = "agent.crt"
	keyFile    = "agent.key"
	caFile     = "ca.pem"
)

// Join pins the control plane CA by hash, exchanges the join token for a
// client certificate, and writes the agent config.
func Join(url, token, caHash, dir string) (*Config, error) {
	url = strings.TrimRight(url, "/")
	if _, err := os.Stat(filepath.Join(dir, configFile)); err == nil {
		return nil, fmt.Errorf("this node already joined (%s exists); remove it to re-join", filepath.Join(dir, configFile))
	}

	// 1. Fetch the CA without verification, then pin it by hash.
	insecure := &http.Client{Timeout: 20 * time.Second, Transport: &http.Transport{
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, //nolint:gosec // verified by hash below
	}}
	resp, err := insecure.Get(url + "/agent/v1/ca")
	if err != nil {
		return nil, fmt.Errorf("fetch CA: %w", err)
	}
	caPEM, err := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	resp.Body.Close()
	if err != nil {
		return nil, err
	}
	if got := pki.Fingerprint(caPEM); got != caHash {
		return nil, fmt.Errorf("CA fingerprint mismatch: got %s, expected %s", got, caHash)
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(caPEM) {
		return nil, errors.New("invalid CA certificate")
	}

	// 2. From here on, the control plane certificate is verified.
	keyPEM, csrPEM, err := pki.NewCSR()
	if err != nil {
		return nil, err
	}
	secure := &http.Client{Timeout: 20 * time.Second, Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}}}
	body, _ := json.Marshal(map[string]string{"token": token, "csr": string(csrPEM)})
	resp, err = secure.Post(url+"/agent/v1/join", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("join: %w", err)
	}
	defer resp.Body.Close()
	var out struct {
		ServerID string `json:"server_id"`
		Name     string `json:"name"`
		Cert     string `json:"cert"`
		Error    string `json:"error"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&out); err != nil {
		return nil, fmt.Errorf("join: %s", resp.Status)
	}
	if resp.StatusCode != http.StatusCreated {
		return nil, fmt.Errorf("join rejected: %s", out.Error)
	}

	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	cfg := &Config{URL: url, ServerID: out.ServerID, Name: out.Name}
	raw, _ := json.MarshalIndent(cfg, "", "  ")
	for name, data := range map[string][]byte{keyFile: keyPEM, certFile: []byte(out.Cert), caFile: caPEM, configFile: raw} {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o600); err != nil {
			return nil, err
		}
	}
	return cfg, nil
}

func loadConfig(dir string) (*Config, *tls.Config, error) {
	raw, err := os.ReadFile(filepath.Join(dir, configFile))
	if err != nil {
		return nil, nil, fmt.Errorf("not joined yet (run `byrgi-agent join`): %w", err)
	}
	var cfg Config
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, nil, err
	}
	cert, err := tls.LoadX509KeyPair(filepath.Join(dir, certFile), filepath.Join(dir, keyFile))
	if err != nil {
		return nil, nil, err
	}
	caPEM, err := os.ReadFile(filepath.Join(dir, caFile))
	if err != nil {
		return nil, nil, err
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(caPEM) {
		return nil, nil, errors.New("invalid CA file")
	}
	return &cfg, &tls.Config{Certificates: []tls.Certificate{cert}, RootCAs: pool, MinVersion: tls.VersionTLS12}, nil
}
