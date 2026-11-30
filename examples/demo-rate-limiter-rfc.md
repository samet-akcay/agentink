# API Rate Limiter — Design RFC

## Architecture

```mermaid
flowchart LR
  C[Client] --> GW[API Gateway]
  GW --> R[(Redis\nSliding Window)]
  GW -. fallback .-> M[In-Memory\nToken Bucket]
```

## Proposed Strategy

> [!DECISION]
> Enforce a **sliding window counter** in Redis (`100 req/min` per API key) and return `429 Too Many Requests` with a `Retry-After` header.

> [!RISK]
> If Redis is unreachable, failing open lets burst traffic hit Postgres directly. Falling back to a local token bucket caps blast radius per node.

> [!QUESTION]
> How should we handle **Enterprise keys**: hard 10× cap, or soft cap with Slack/PagerDuty alert?
