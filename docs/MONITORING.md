# Monitoring

Flawtrail can tell your monitoring how it is doing, over
[OpenTelemetry](https://opentelemetry.io): Grafana, Datadog, Honeycomb, Azure
Monitor, New Relic, or anything else that takes OTLP over HTTP. It is off until you
set an address. Nothing is ever sent anywhere else.

Without any of this, **Settings → Status** shows what works and what doesn't, and
`GET /api/health` answers `200` when the app and its database do.

## Turn it on

In `.env`, and then restart the web app and the worker:

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp.example.com
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic%20...     # when your provider asks for one
```

These are the standard variables of OpenTelemetry, so the instructions of your
provider apply as they are. Grafana Cloud shows both values under *OpenTelemetry* →
*Configure*. The address is the one without `/v1/traces` at the end, and the port
for HTTP (usually 4318), not the one for gRPC (4317).

On Kubernetes: `telemetry.endpoint` in the values of the chart, see
[Kubernetes](KUBERNETES.md).

In Docker, `localhost` is the container itself. A collector on the same machine is
`http://host.docker.internal:4318` with Docker Desktop, and its name when it is in the
same Compose project.

### No Grafana yet?

This starts one on your machine, with the dashboard in it. You need a copy of the
repository, because a release doesn't have the file:

```sh
docker compose -f docker-compose.monitoring.yml up -d
```

Set `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318`, restart, and open
<http://localhost:3030>. It is for trying things out: it keeps nothing, and everyone
on the machine is an administrator in it.

That address is for a Flawtrail without Docker. When it runs in Docker too, set
`http://collector:4318` and start both together:

```sh
docker compose -f docker-compose.yml -f docker-compose.monitoring.yml --profile app up -d
```

## The dashboard

[`flawtrail.json`](../deploy/chart/dashboards/flawtrail.json) shows
whether every part works, how many requests come in and how long they take, the
slowest pages, the work in the background, other systems, plugins and AI. In Grafana:
**Dashboards → New → Import**, and choose your Prometheus, or anything that speaks its
language, such as Mimir. The chart for Kubernetes can add it for you.

![The dashboard in Grafana](images/monitoring.png)

## What is worth an alert

| When | Prometheus |
|---|---|
| A part has been down for five minutes: the database, the worker, the browser for PDFs, storage | `min by (check_name) (app_check_up) == 0`, for 5m |
| Nothing has been heard from the worker | `absent_over_time(app_queue_waiting[10m])` |
| Work is piling up | `max(app_queue_oldest_seconds) > 600`, for 5m |
| The last good backup is older than two days | `min(app_backup_age_seconds) > 172800` |

## What is sent, and what never is

This goes to another system, often one that more people can see. So it never holds
**what somebody wrote, looked for or uploaded, who did it, or an address with an id or
a token in it**. Requests are named after their route (`/findings/:id`), database
queries come with `$1` in place of every value, and an error comes with its kind and
its place in the code, but not its message, because a message can quote a finding.

What the monitoring does learn: how much is used and when, the names of your plugins,
the host names of systems they and your webhooks contact, and which AI model you use.

**Traces** follow a request through the app and its database queries, a job through the
worker (a PDF: opening the browser, loading the report, laying it out, printing), and a
call to a plugin, an AI provider, a webhook or storage. When a page or a job fails, the
log line has the id of the trace.

**Metrics**, with the names Prometheus gives them:

| Metric | What it tells |
|---|---|
| `http_server_request_duration_seconds` | Requests, by route, method and status |
| `http_client_request_duration_seconds` | Requests to other systems, by host |
| `app_check_up` | 1 or 0 for each part, as on the status page |
| `app_queue_waiting`, `app_queue_oldest_seconds` | Jobs that could have started, and the age of the oldest |
| `app_job_duration_seconds` | Jobs, by type; `error_type` is there when one failed |
| `app_backup_age_seconds` | Time since the last backup that worked |
| `app_plugin_duration_seconds` | Runs of plugins, by plugin |
| `app_live_people`, `app_live_texts` | Who is writing at the moment: how many, not who |
| `gen_ai_client_operation_duration_seconds`, `gen_ai_client_token_usage` | Answers of the AI provider and their tokens, by model |
| `nodejs_*`, `v8js_*` | Memory and load of each server |

**Logs** aren't sent this way. Both servers write theirs to standard output, where
Docker and Kubernetes pick them up; the worker's are JSON.

The process that runs plugins sends nothing: it has no network to send it over.

## More settings

| Variable | |
|---|---|
| `OTEL_TRACES_SAMPLER=parentbased_traceidratio` with `OTEL_TRACES_SAMPLER_ARG=0.1` | Keeps one trace in ten. Metrics still count everything. |
| `OTEL_METRIC_EXPORT_INTERVAL=60000` | How often metrics are sent, in milliseconds. |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | Different addresses for each, in full. With only one of them set, only that is sent. |
| `OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production` | Labels of your own on everything. |
| `OTEL_SDK_DISABLED=true` | Off, whatever else is set. |

The servers call themselves `flawtrail-web` and `flawtrail-worker`.
`OTEL_SERVICE_NAME` changes that, but set it for each on its own: in a shared `.env` both
would get the same name.

When a reverse proxy in front takes part in tracing, its traces continue in the app once
`TRUST_PROXY` is set. Without it, a `traceparent` header is ignored, so that nobody
outside can put things in your traces.

## Nothing arrives

- The web app and the worker log `[telemetry]` and the reason, at most every ten minutes.
- `404` usually means the address already ends in `/v1/traces`; `401` or `403` that the
  header is missing, or that its space isn't written as `%20`.
- The first metrics come after a minute, and there are no traces until somebody opens a
  page.
