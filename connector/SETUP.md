# Claude connector for the Studio: setup, tools and test plan

Everything below happens in the Cloudflare account **Conversationswithami@gmail.com's Account** (ID starts `6c021fe08`), the one that holds the website.

## What it is
A separate Cloudflare Worker (`cwa-mcp-connector`) at **https://cwa-mcp-connector.conversationswithami.workers.dev/mcp**. It shares the website's D1 database and the R2 bucket `cwa-studio-files`. It reuses the Studio's own code for issues, the email design, test sending, "Structure with Claude" and the thumbnail drawing.

It has **no** tool that sends to subscribers, deletes anything, changes settings or publishes. Those tools do not exist in the code. Its Resend key can only send (set it up as "Sending access" in Resend), so it cannot touch the audience even by mistake.

## Tools
| Tool | What it does |
|---|---|
| `list_episodes` | Published episodes with number, hook, guest, company, kind, and whether the photos are saved. Read-only. |
| `add_photo_from_url` | Saves a guest's or Ami's photo with an episode (or one short) from a public https address. Never overwrites unless `replace_existing`. |
| `get_photo_upload_url` | Returns a one-time, 30-minute address to PUT a photo to. Never overwrites unless `replace_existing`. |
| `make_episode_thumbnails` | Draws Wide, Square and Short with the Studio's own drawing file; returns full-size links. Always new files. |
| `make_short_thumbnail` | Draws one 1080x1920 short with its own headline and number. |
| `list_thumbnails` | Thumbnails made through the connector, with fresh links. |
| `list_issues` / `get_issue` | Read issues. |
| `structure_notes` | Runs "Structure with Claude" on notes; returns the result, saves nothing. |
| `create_issue_draft` | New draft only, marked as made through the connector. Refuses an existing number. |
| `update_issue_draft` | Changes a draft Ami names (`ami_named_this_issue` must be true). Refuses sent issues. |
| `preview_issue` | Link to the email preview (30 days). |
| `send_test_email` | One `[TEST]` copy to Ami's fixed address. Takes no address. |

Every call is written to the D1 table `connector_log` (time, tool, what it was asked, what it did; photo data is left out).

## Setup (in this order)
1. **Publish the website changes** (the Studio page, `js/thumbnail-draw.js`, `thumbnail-render.html`, `functions/...`). The connector draws on `https://www.conversationswithami.com/thumbnail-render.html`, so this must be live first. Confirm the Pages project has the R2 binding `PHOTOS` -> `cwa-studio-files` (production and preview).
2. **Resend key (sending only):** Resend > API Keys > Create > permission **Sending access** > domain `conversationswithami.com`. Copy it once.
3. **Deploy the Worker** from a terminal signed in as that Cloudflare account:
   ```
   cd connector
   npm install
   npx wrangler login
   npx wrangler deploy
   ```
   The Worker uses its free workers.dev address (the domain conversationswithami.com is in a different Cloudflare account). Preview URLs are switched off.
4. **Secrets** (each command asks you to paste the value; never put them in files or chat):
   ```
   npx wrangler secret put ALLOWED_EMAIL      # the one email that may use the connector
   npx wrangler secret put TEST_EMAIL_TO      # where test newsletters go (your own address)
   npx wrangler secret put RESEND_API_KEY     # the sending-only key from step 2
   npx wrangler secret put ANTHROPIC_API_KEY  # for structure_notes
   npx wrangler secret put LINK_SECRET        # any long random string; signs image links
   ```
5. **Cloudflare Access (the sign-in):** Zero Trust > Access controls > Applications > Add > **Self-hosted**.
   - Application 1: domain `cwa-mcp-connector.conversationswithami.workers.dev`, path `mcp`. Policy: Allow, email is your address. Under Advanced settings turn on **Managed OAuth**. Save, then copy the **Application Audience (AUD) tag**.
   - Application 2 and 3 (so Claude can upload photos and open finished images without a login): same host, paths `upload/*` and `f/*`, each with a policy of action **Bypass**, include **Everyone**. These addresses protect themselves (one-time token / signed link).
   - Put your team domain (Zero Trust > Settings > Custom pages, e.g. `yourteam.cloudflareaccess.com`) and the AUD tag into `connector/wrangler.jsonc` (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`) and run `npx wrangler deploy` again. Until both are set, nobody gets in.
   - If claude.ai can't sign in with Managed OAuth, the fallback in Cloudflare's docs is an **Access for SaaS** OIDC app with Workers OAuth Provider. Tell Claude if that happens.
6. **Add it in claude.ai** (organization plan): Organization settings > Connectors > Add custom connector > URL `https://cwa-mcp-connector.conversationswithami.workers.dev/mcp`. Sign in with Cloudflare Access when asked. Then each user (you) enables it in a chat.
7. **Allowed domains** (Claude settings > capabilities > network): add `cwa-mcp-connector.conversationswithami.workers.dev`. That one host serves photo uploads and finished images. For `add_photo_from_url`, the photo's own host is fetched by the connector, not by Claude, so it needs no entry.

## Test plan
1. **Read-only:** ask Claude to "list the episodes". Expect 21 episodes with hooks, guests and kinds.
2. **Thumbnails for Episode 21:** upload the guest photo and your photo (add_photo_from_url or get_photo_upload_url), ask for the three thumbnails, then in the Thumbnail Studio page load Episode 21 (the saved photos appear), download the three files, and compare each pair side by side. They should match; the page and connector use the same drawing file.
3. **Newsletter:** ask Claude to create a draft issue (a new number), then `preview_issue`, then `send_test_email`. Open the Studio: the draft shows the warning "Made through the Claude connector". Do not press Send.

Nothing in this plan sends to subscribers.
