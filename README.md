# TopGroup Next — core-feature port

A new Next.js App Router / TypeScript frontend and Supabase PostgreSQL + Auth backend inspired by the uploaded TopGroup Rails repository (commit b9c0e340c6818b6f289338ac53a0683a244cb809). This is a partial functional reimplementation, not a drop-in replacement or a complete migration of all Rails behavior. Original BSD license retained.

## Setup

1. Install Node.js 22 and create a new Supabase project.
2. Run `supabase/migrations/202611260001_core.sql` in the project's SQL Editor once (or apply via Supabase CLI migrations). Requires PostgreSQL 15+ for NULLS NOT DISTINCT. Do not apply to an existing production database without reviewing it.
3. Copy `.env.example` to `.env.local` and populate the project URL and anon/public key from Supabase. Never use the service-role key in browser configuration.
4. In Supabase Authentication, enable email/password and set Site URL to `http://localhost:3000`, adding your production URL when deploying. Configure email delivery and confirmation settings as appropriate.
5. Run `npm install`, `npm run typecheck`, `npm run build`, then `npm run dev`. Visit http://localhost:3000. Sign up and confirm email if required. Set your display username using your profile button.
6. For deployment, import into a Next.js-capable host, configure the same public environment variables, and use `npm run build`.

## Source mapping

| Rails source | New implementation |
|---|---|
| Story, stories controller | stories table, feed, create/edit/delete, link and text stories |
| Comment, comments controller | comments table, recursive UI, same-story parent FK, depth limit 18 |
| Vote | votes table, transactional cast_vote and private voter identities |
| User, login/signup | Supabase email/password Auth, profiles trigger and username editing |
| Category, Tag, Tagging | categories, tags, taggings and filtering |
| SavedStory | saved_stories and saved feed |
| Moderation/flags | separate reports table and report submission only |
| Home, Search | client-side new/top/hot/search views; approximate ranking |

## Intentional changes and remaining work

- Ordinary positive/negative votes replace TopGroup' upvote/flag scoring. Reports are separate. No self-vote restriction or automatic author vote.
- Open signup replaces invitation tree. The original 90-day discussion lock and 6-hour editing restrictions are not implemented. Comments inherit story tags and have no title, as in the original.
- UUIDs replace short IDs; no original database or user password import. No existing production data was included in the archive.
- Not ported: moderator dashboard and actions, ban handling, invitation requests, private messages, notifications, RSS, external integrations, 2FA UI, password reset UI, karma, original ranking/search algorithms, user tag preferences, jobs, background tasks, and original automated tests.
- Client-side feed currently reads up to 200 recent stories and 1,000 comments/profiles, subject to Supabase API row limits. Search and counts are only for loaded rows. Production needs server-side pagination, per-thread retrieval, search indexes, aggregated counts, report queue, rate limits and abuse controls. Story/tag creation is not atomic; if tag insertion fails the story remains and UI displays a warning.
- Browser client only; no SSR authentication or SEO-friendly individual story routes. Story links use `?story=UUID`. Seed tags are illustrative, editable via Supabase dashboard.
- Owner deletion scrubs text and preserves thread structure; moderation and retention requirements need review before production.
- Build, database migration and browser integration are not verified in this environment: npm dependencies were not cached and no Supabase instance was provided. Treat as development source, not production-ready software.

## Acceptance checks after setup

- Sign up two accounts; create a story, choose tags, submit root and nested replies.
- Toggle upvote, switch to downvote, toggle off. Check both accounts' totals and refresh persistence.
- Verify unauthorized users cannot edit another user's story or comment, submit votes while signed out, or read the reports/votes tables directly.
- Try a cross-story parent ID and a reply beyond depth 18; database must reject them.
- Delete a comment with children and verify its text is scrubbed while children remain. Save/unsave a story, filter by tag and search.
- Review reports via the Supabase admin dashboard. Test RLS using non-admin anon/authenticated sessions rather than SQL Editor (which bypasses RLS).
