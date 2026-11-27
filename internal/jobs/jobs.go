// Package jobs is the PostgreSQL-backed job queue. The MVP needs no broker:
// jobs are claimed with SELECT ... FOR UPDATE SKIP LOCKED, so several control
// plane replicas can share the table safely.
package jobs

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Kind string

const (
	KindDeploy Kind = "deploy"
	KindStop   Kind = "stop"
	// KindPurgeCache deletes a model revision from a node's cache; it has no
	// deployment, its arguments are in Payload.
	KindPurgeCache Kind = "purge_cache"
)

type Job struct {
	ID           string
	ServerID     string
	Kind         Kind
	DeploymentID string // empty for KindPurgeCache
	Payload      []byte // JSON
	Attempts     int
}

type execer interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// Enqueue adds a job; pass a transaction to enqueue atomically with the
// deployment row. It also notifies listeners so the agent stream wakes up.
func Enqueue(ctx context.Context, q execer, serverID string, kind Kind, deploymentID string) (string, error) {
	return EnqueuePayload(ctx, q, serverID, kind, deploymentID, nil)
}

// EnqueuePayload is Enqueue with JSON arguments (deploymentID may be empty).
func EnqueuePayload(ctx context.Context, q execer, serverID string, kind Kind, deploymentID string, payload []byte) (string, error) {
	if payload == nil {
		payload = []byte("{}")
	}
	var id string
	err := q.QueryRow(ctx,
		`INSERT INTO jobs (server_id, kind, deployment_id, payload) VALUES ($1, $2, NULLIF($3, '')::uuid, $4) RETURNING id`,
		serverID, kind, deploymentID, payload).Scan(&id)
	if err != nil {
		return "", err
	}
	_, err = q.Exec(ctx, `SELECT pg_notify('byrgi_jobs', $1)`, serverID)
	return id, err
}

// ClaimNext marks the oldest queued job for serverID as sent and returns it.
// It returns (nil, nil) when there is nothing to do.
func ClaimNext(ctx context.Context, pool *pgxpool.Pool, serverID string) (*Job, error) {
	j := &Job{}
	err := pool.QueryRow(ctx, `
		UPDATE jobs SET status = 'sent', sent_at = now(), updated_at = now(), attempts = attempts + 1
		WHERE id = (
			SELECT id FROM jobs
			WHERE server_id = $1 AND status = 'queued'
			ORDER BY created_at
			FOR UPDATE SKIP LOCKED
			LIMIT 1)
		RETURNING id, server_id, kind, COALESCE(deployment_id::text, ''), payload, attempts`, serverID).
		Scan(&j.ID, &j.ServerID, &j.Kind, &j.DeploymentID, &j.Payload, &j.Attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return j, err
}

// Finish records the final outcome of a job.
func Finish(ctx context.Context, pool *pgxpool.Pool, jobID string, ok bool, errMsg string) error {
	status := "done"
	if !ok {
		status = "failed"
	}
	_, err := pool.Exec(ctx,
		`UPDATE jobs SET status = $2, last_error = $3, updated_at = now() WHERE id = $1 AND status = 'sent'`,
		jobID, status, errMsg)
	return err
}

// RequeueInFlight puts jobs that were sent to a server back in the queue.
// Called when an agent (re)connects: agents treat deploys idempotently, so a
// job that was interrupted by a disconnect is safely retried.
func RequeueInFlight(ctx context.Context, pool *pgxpool.Pool, serverID string) error {
	_, err := pool.Exec(ctx,
		`UPDATE jobs SET status = 'queued', updated_at = now() WHERE server_id = $1 AND status = 'sent'`, serverID)
	return err
}
