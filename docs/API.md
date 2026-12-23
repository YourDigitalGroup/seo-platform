# Platform API for agents

An outside agent (for example Dot) can do anything a Super Admin can do in the console. It uses an API key that a Super Admin creates in the console. The agent swaps the key for a one-hour session, then calls the same tables and functions the console uses. The same database rules (row-level security) apply to it as to a person.

## 1. Create a key

1. In the console, open Admin, then Team & access, then the **Keys** tab.
2. Under **API access**, click **Create key**.
3. Name the key after the agent, for example `Dot`, and click **Create key**.
4. Copy the key straight away. It starts with `seop_` and is only shown this once. The platform keeps only a scrambled copy (a SHA-256 hash).
5. Give the key to the agent as a secret, for example in an environment variable. Don't paste it into chat or commit it to a repository.

Each key creates its own API user. In the team list that user shows as "Dot (API)", with the Super Admin role.

Revoking a key from the same screen does three things:
- the key can't be swapped for a new session;
- the API user is banned;
- the API user's staff profile is removed, so it loses access straight away.

The worst case is that a session already handed out keeps working until it expires, at most one hour later.

## 2. Get a session (the endpoint)

```
POST https://qjmwsxwoefixuuqvkqmz.supabase.co/functions/v1/agent-api
x-api-key: seop_...
Content-Type: application/json

{"action":"token"}
```

The response:

```json
{
  "access_token": "eyJ...",
  "refresh_token": "...",
  "expires_at": 1765300000,
  "expires_in": 3600,
  "token_type": "bearer",
  "supabase_url": "https://qjmwsxwoefixuuqvkqmz.supabase.co",
  "anon_key": "eyJ...",
  "user": { "id": "...", "name": "Dot (API)", "role": "super_admin" }
}
```

`anon_key` is the platform's public key; it is the same one the console ships to every browser. When the session runs out, either call `token` again, or refresh it with the standard Supabase call:

```
POST {supabase_url}/auth/v1/token?grant_type=refresh_token
apikey: {anon_key}
{"refresh_token":"..."}
```

## 3. Call the platform

Send both of these headers on every call:

```
apikey: {anon_key}
Authorization: Bearer {access_token}
```

**Read and write tables** (PostgREST):

```
GET   {supabase_url}/rest/v1/clients?select=id,name,url,tier,status,partner_group_id&status=eq.active
GET   {supabase_url}/rest/v1/deliverables?select=*&client_id=eq.<id>&order=due_at
PATCH {supabase_url}/rest/v1/deliverables?id=eq.<id>      body: {"due_at":"2026-12-15T15:00:00Z"}
```

The main tables:

| Table | What it holds |
| --- | --- |
| `clients` | Clients, with plan, contract and setup |
| `partner_groups` | Partners |
| `profiles` | Staff |
| `deliverables` | The monthly tactics and calendar |
| `content_topics`, `content_drafts` | Content |
| `fixes` | Site fixes |
| `audits` | Audits |

Filters use the PostgREST syntax: `eq.`, `in.(...)`, `gte.`, `order=`, `limit=`.

**Dashboard data in one call:**

```
POST {supabase_url}/rest/v1/rpc/seop_dashboard     body: {}
```

**Run platform jobs** (Edge Functions) with the same two headers:

```
POST {supabase_url}/functions/v1/<function>        body: {...}
```

The jobs the console uses:

| Function | What it does |
| --- | --- |
| `run-audit` | Audits a client |
| `generate-content` | Writes drafts |
| `generate-fixes` | Writes site fixes |
| `publish-wp` | Publishes to a client's WordPress or Fourge site |
| `fourge-link` | A Fourge site and its client, kept in step: connecting, the plan, and edits, dates and approvals made on either side (described at the top of its `core.js`) |
| `generate-report` | Builds a client report |
| `reputation` | Reviews |
| `gsc-manage` | Search Console |
| `gbp` | Business Profile |
| `trello` | Trello cards |
| `notify-handoff` | Sends the setup emails |

Each function takes the same request body the console sends it. To find it, search `index.html` and `assets/*.js` for `functions.invoke('<name>'` or `fnInvoke('<name>'`.

## 4. Good practice for the agent

- Read before you write, and change only the rows you mean to change.
- Prefer the same steps a person would take in the console. The console is the reference for which fields go together.
- Anything the agent sends to a client's live website goes out for real: publishing, fixes and scheduled posts. Have the agent confirm with a person first.
- Every change is made as "Dot (API)", so it can be told apart from changes made by staff.
