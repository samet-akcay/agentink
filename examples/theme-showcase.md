---
title: API Rate Limiter — Design RFC
author: Platform Team
---

# API Rate Limiter — Design RFC

Public API traffic grew 4× this quarter, and a single misbehaving integration took down checkout for eleven minutes last Tuesday. This RFC proposes a per-key rate limiter at the gateway, with a graceful fallback when the shared store is unavailable.

## Architecture

```mermaid
flowchart LR
  C[Client] --> GW[API Gateway]
  GW --> R[(Redis\nSliding Window)]
  GW -. fallback .-> M[In-Memory\nToken Bucket]
```

## Options Considered

| Strategy | Accuracy | Memory | Burst handling |
| :--- | :--- | :--- | :--- |
| Fixed window | Low | O(1) | Poor at edges |
| Sliding window counter | High | O(1) | Smooth |
| Token bucket | High | O(1) | Configurable |

## Proposed Strategy

> [!DECISION]
> Enforce a **sliding window counter** in Redis (`100 req/min` per API key) and return `429 Too Many Requests` with a `Retry-After` header.

```ts
const allowed = await limiter.hit(apiKey, { limit: 100, windowMs: 60_000 });
if (!allowed) return reply.code(429).header("Retry-After", "30").send();
```

> [!RISK]
> If Redis is unreachable, failing open lets burst traffic hit Postgres directly. Falling back to a local token bucket caps blast radius per node.

> [!QUESTION]
> How should we handle **Enterprise keys**: hard 10× cap, or soft cap with Slack/PagerDuty alert?
