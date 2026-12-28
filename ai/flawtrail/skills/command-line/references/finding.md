# A finding in a file

````markdown
---
title: Any customer can read the orders of others
cvss: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N
cwe: 639
affected:
  - GET /orders/{id}
---

## Description
The API checks who calls, but not whose order it is.

## Impact
One customer can read the names, addresses and orders of all others.

## Steps to reproduce
1. Sign in as a customer.
2. Ask for an order of somebody else, such as `GET /orders/7`.

## Recommendation
Compare the customer of the order with the one in the token.

## Evidence

### Bob reads an order of alice

```http
GET /orders/7 HTTP/1.1
Host: app.example
Authorization: Bearer [removed]

HTTP/1.1 200 OK

{"id":7,"customer":"alice"}
```

![The same in the app](order.png)
````

- What a good title, impact and rating are is in the skill [pentest](../../pentest/SKILL.md).
- The heading above a piece of evidence is its caption. Pictures are read from beside the file.
- All of it can end up in the report. What is only for the team goes in `--team-note`.
- `flawtrail new finding.md --dry-run` shows what Flawtrail would get.
- To correct it, change the file and run `flawtrail edit <finding> finding.md`. The evidence isn't sent
  again: `flawtrail evidence add` and `evidence remove` change that.
