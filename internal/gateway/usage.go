package gateway

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// UsageSync copies LiteLLM's spend logs into Byrgi's usage_events table.
//
// LiteLLM writes one row per request to "LiteLLM_SpendLogs" in its own
// database, in batches, so rows can appear a little after their start time.
// Each pass re-reads a trailing window and inserts by request id, which makes
// the copy idempotent. Only this file knows LiteLLM's table layout.
type UsageSync struct {
	Byrgi   *pgxpool.Pool
	LiteLLM *pgxpool.Pool
	Log     *slog.Logger

	// Overlap is how far back each pass re-reads (default 15 minutes).
	Overlap time.Duration
	// Batch is the max rows per query (default 5000).
	Batch int
}

func (u *UsageSync) Run(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		if n, err := u.Sync(ctx); err != nil && ctx.Err() == nil {
			u.Log.Warn("usage sync", "err", err)
		} else if n > 0 {
			u.Log.Info("usage sync", "new_requests", n)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// Sync copies new spend log rows and returns how many were inserted.
func (u *UsageSync) Sync(ctx context.Context) (int, error) {
	overlap, batch := u.Overlap, u.Batch
	if overlap == 0 {
		overlap = 15 * time.Minute
	}
	if batch == 0 {
		batch = 5000
	}
	var since time.Time
	if err := u.Byrgi.QueryRow(ctx, `SELECT COALESCE(max(started_at), 'epoch') FROM usage_events`).Scan(&since); err != nil {
		return 0, err
	}
	// LiteLLM's "startTime" is a timestamp without time zone, in UTC.
	since = since.Add(-overlap).UTC()

	total := 0
	for {
		rows, err := u.LiteLLM.Query(ctx, `
			SELECT request_id, "startTime", COALESCE(api_key, ''), COALESCE(NULLIF(model_group, ''), model, ''),
			       COALESCE(prompt_tokens, 0), COALESCE(completion_tokens, 0), COALESCE(total_tokens, 0), COALESCE(spend, 0),
			       COALESCE(NULLIF(status, ''), 'success')
			FROM "LiteLLM_SpendLogs"
			WHERE "startTime" >= $1
			ORDER BY "startTime", request_id
			LIMIT $2`, since, batch)
		if err != nil {
			return total, err
		}
		b := &pgx.Batch{}
		n := 0
		last := since
		for rows.Next() {
			var (
				id, key, model string
				status         string
				start          time.Time
				pt, ct, tt     int64
				spend          float64
			)
			if err := rows.Scan(&id, &start, &key, &model, &pt, &ct, &tt, &spend, &status); err != nil {
				rows.Close()
				return total, err
			}
			b.Queue(`INSERT INTO usage_events (request_id, started_at, api_key_hash, model, prompt_tokens, completion_tokens, total_tokens, spend, status)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (request_id) DO NOTHING`, id, start, key, model, pt, ct, tt, spend, status)
			n++
			last = start
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return total, err
		}
		if n == 0 {
			return total, nil
		}
		res := u.Byrgi.SendBatch(ctx, b)
		for i := 0; i < n; i++ {
			tag, err := res.Exec()
			if err != nil {
				res.Close()
				return total, err
			}
			total += int(tag.RowsAffected())
		}
		if err := res.Close(); err != nil {
			return total, err
		}
		if n < batch || !last.After(since) {
			return total, nil
		}
		since = last
	}
}
