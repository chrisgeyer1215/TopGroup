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
| Story, stories controller | stories table, feed, create/edit/delete, link and text posts |
| Comment, comments controller | comments table, recursive UI, same-post parent FK, depth limit 18 |
| Vote | votes table, transactional cast_vote and private voter identities |
| User, login/signup | Supabase email/password Auth, profiles trigger and username editing |
| Category, Tag, Tagging | categories, tags, taggings and filtering |
| SavedStory | saved_stories and saved feed |
| Moderation/flags | separate reports table and report submission only |
| Home, Search | PostgreSQL-backed paginated feed, tag filtering and database-side search/ranking |

## Intentional changes and remaining work

- Ordinary positive/negative votes replace TopGroup' upvote/flag scoring. Reports are separate. No self-vote restriction or automatic author vote.
- Open signup replaces invitation tree. The original 90-day discussion lock and 6-hour editing restrictions are not implemented. Comments inherit post tags and have no title, as in the original.
- UUIDs replace short IDs; no original database or user password import. No existing production data was included in the archive.
- Not ported: moderator dashboard and actions, ban handling, invitation requests, private messages, notifications, RSS, external integrations, 2FA UI, password reset UI, karma, original ranking/search algorithms, user tag preferences, jobs, background tasks, and original automated tests.
- The community feed is served through the `community_page` RPC with 30 posts per page and scoped thread retrieval. Threaded discussions use progressive loading to preserve parent/reply relationships. Search currently uses substring matching and may need a trigram/full-text index for very large communities. Post/tag creation is atomic through the `save_post` RPC.
- Browser client only; no SSR authentication or SEO-friendly individual post routes. Post links use `?story=UUID`. Seed tags are illustrative, editable via Supabase dashboard.
- Owner deletion scrubs text and preserves thread structure; moderation and retention requirements need review before production.
- Build, database migration and browser integration are not verified in this environment: npm dependencies were not cached and no Supabase instance was provided. Treat as development source, not production-ready software.

## Acceptance checks after setup

- Sign up two accounts; create a post, choose tags, submit root and nested replies.
- Toggle upvote, switch to downvote, toggle off. Check both accounts' totals and refresh persistence.
- Verify unauthorized users cannot edit another user's post or comment, submit votes while signed out, or read the reports/votes tables directly.
- Try a cross-post parent ID and a reply beyond depth 18; database must reject them.
- Delete a comment with children and verify its text is scrubbed while children remain. Save/unsave a post, filter by tag and search.
- Review reports via the Supabase admin dashboard. Test RLS using non-admin anon/authenticated sessions rather than SQL Editor (which bypasses RLS).

## Administration (upgrade)

For an existing installation, run **only** `supabase/migrations/202611260002_admin.sql` in Supabase SQL Editor. For a fresh install, run the core migration first, then the admin migration. Back up the database before upgrading.

1. Register and confirm your own account through the homepage.
2. In the privileged Supabase SQL Editor, run the following after replacing the example email with your actual registered email:

```sql
update public.profiles p set role = 'admin'
from auth.users u where u.id = p.id and lower(u.email) = lower('admin@example.com')
returning p.id, p.username, p.role;
```

3. Sign in on the homepage and visit `/admin`. No default password or service-role key is required. Never expose a service-role key in browser environment variables.

Admins can assign roles, suspend/reinstate participation, manage categories and tags, remove posts and comments, review reports, and view audit logs. Moderators can remove content, manage reports and view audit logs. Suspended users may still sign in and read public content but cannot post, comment, edit, vote, save or report. For an actual authentication ban, use Supabase Authentication > Users. Content removal uses the existing irreversible scrub triggers; it cannot be restored from the UI. Foreign keys prevent removing categories/tags in use. Report status changes are separate from content removal. Staff cannot change their own access via the dashboard. Direct SQL bootstrap changes are not recorded in the application audit table. User roles and suspension state are visible in the public profiles table; emails are not exposed by this app. All staff actions are checked in database RPCs, not merely hidden by UI. The Admin link appears for active staff accounts; non-staff cannot access staff operations. No site settings editor or Auth account deletion is included.

### Verify after migration
- Sign in as a regular user: `/admin` denies access; direct `admin_action` calls fail.
- Sign in as moderator: content removal/report status succeeds; role changes and taxonomy writes fail.
- Sign in as admin: assign a role, suspend a test account, manage unused categories/tags, and verify audit entries.
- As the suspended account, attempt to post, comment, vote, save and report; each write should fail. Reinstate and retry.
- Confirm existing discussions still load and deleted content is scrubbed.

Runtime build and database integration require local verification; do not deploy before completing these checks.

## Members-only access

After the core and admin migrations, apply `supabase/migrations/202611260003_members_only.sql` in Supabase SQL Editor. This removes anonymous reads of posts, comments, categories, tags, profiles and vote totals. The application checks authentication before loading or showing community content and redirects guests to `/login`. Login preserves supported post links and the admin destination. Sign-up remains available on the login page; disable new sign-ups in Supabase Auth if membership must be invitation-only. Configure the Auth Site URL and allow your application's `/login` confirmation redirect (including the intended query string) in Supabase URL Configuration. Existing accounts and content are unchanged. Staff role checks remain in place; suspended accounts retain read access, as before.

Verify in a private browser window: `/`, `/?story=<existing UUID>` and `/admin` redirect to login without showing content; a signed-in member can read posts and comments; a non-staff member cannot access administration; signing out returns to login. With an anonymous Supabase client, SELECT on stories/comments and the `vote_totals` RPC must fail. Repeat with a signed-in client and verify reads succeed. No full build or live database test is implied by patch validation.

### Administrator-approved membership
Apply `202611260004_approval.sql` after the core, admin and members-only migrations. Existing administrators and moderators remain approved; all ordinary users (including existing accounts) require approval. New accounts default to pending. In Admin → Users, click Approve or Revoke approval. Pending members see only the login/approval screen. Database reads and participation are restricted by approval; suspended approved users retain read access. To bootstrap an administrator from SQL Studio, set both role='admin' and approved=true on the intended profile. Test pending, approved, revoked and anonymous accounts before deployment.

### Unpublished post drafts
The new-post form saves title, URL, description and selected tags to local browser storage, scoped to the signed-in user. Closing the panel, navigation and refresh preserve the draft. Publishing successfully or choosing Discard draft removes it. Drafts are not synchronized across devices and browser storage is not encrypted; avoid confidential drafts on shared computers. The dedicated editor described below replaces the earlier prompt-based editor.

### Dedicated post editor
After the approval migration, apply `supabase/migrations/202611260005_post_editor.sql` once. New post opens `/posts/new`; Edit opens `/posts/<uuid>/edit`. The new editor retains existing creation drafts and stores edit drafts separately by user and post. Cancel preserves the draft; Discard draft restores the original values; successful saves clear the draft and open the discussion. Markdown preview and grouped tags are supported. Post and tag updates are atomic through the `save_post` invoker RPC and existing RLS. Only approved active members can use the editor, and only owners can edit their own non-deleted posts. Test guest/pending redirects, suspended and non-owner denial, refresh and cancel draft restoration, successful creation/edit, and rollback on invalid tags. Existing discussion links remain unchanged.

### Member profiles
Apply `supabase/migrations/202611260006_profiles.sql` after the previous migrations. `/profile` is your own account page; `/users/<uuid>` shows an approved member's profile. Click a username in a post or comment to open it. Members can edit their own display name, username, bio, location and website; suspended members cannot edit profile fields. Activity is paginated; saved posts and account email are shown only to the owner. Password changes use Supabase Auth and may require reauthentication depending on Auth settings. Profile avatars are initials, not uploaded images. Verify guest/pending denial, approved member access, cross-account update denial, saved-post privacy, and approval revocation before deployment.

### Content links and line breaks
Run `npm install` after applying this update to install `remark-gfm` and `remark-breaks`. Posts, comments and the post editor preview share a Markdown renderer. Plain HTTP/HTTPS and `www.` URLs become clickable links; explicit Markdown links still work. Single line breaks are rendered as HTML line breaks and blank lines retain normal Markdown paragraph formatting. Raw HTML is not enabled and react-markdown's default URL safety filtering remains in place. Links use normal browser navigation. Existing stored content benefits automatically; no database migration is necessary. Check a post containing a bare URL, a Markdown link, two consecutive text lines, a blank line, and a fenced code block in both Preview and the published discussion. Verify links inside code blocks remain literal and unsafe Markdown link schemes cannot navigate.

## Flat colored tags
Apply `supabase/migrations/202611260007_flat_tags.sql` after migration 006. Back up first: this removes the categories table and tag category associations, preserving tag IDs and post taggings. Existing tags receive a neutral gray color. If legacy tag names differ only in case or surrounding whitespace, the migration rolls back; resolve duplicates before retrying. Approved, non-suspended members can create and select shared tags in either post editor with a name and color picker. Tags are created immediately, independent of post publication. Duplicate names reuse the existing tag and its color. Administrators retain rename, recolor and unused-tag deletion permissions. No dependency changes.

### Permanent deletion (administrators only)

Apply `supabase/migrations/202611260008_permanent_deletion.sql` after the previous migrations. In Admin → Users, suspend an account before using **Delete permanently**. In Posts or Comments, remove content first, then use **Delete permanently**. After `202612120001_staff_permissions_and_directory.sql`, moderators have the same staff permissions as administrators, including permanent deletion. The server rechecks the required status and staff role on every request.

Purging a user deletes the Supabase Auth account and profile but preserves their authored posts and comments. Their author references are set to NULL and the community displays the author as ‘deleted user’. The user's votes, bookmarks and reports they submitted are removed; reports submitted by other members about their content remain. Support requests are retained with a snapshot requester label. Purging a removed post deletes its entire discussion and related records. Purging a removed comment preserves surviving replies by promoting them to top-level comments. Audit entries are retained, including identifiers; database backups may retain historical data. An existing JWT may remain valid until expiry, but the deleted profile cannot pass membership checks. Deletion is irreversible in the live application. Back up the database first. The deleted email may register again and will require approval as usual.

### Advanced post editor and private images
Run `supabase/migrations/202611260009_post_images.sql` once after migration 008. Both post editors include Markdown formatting controls, tables, image file upload, clipboard paste, drag/drop, and preview. Images are uploaded to a private `post-images` bucket (5 MiB per image); only approved members can download them, and active approved members can upload into their own UUID folder. External embedded images are blocked to avoid automatic third-party tracking. Markdown stores a private object reference, not a public URL. Existing draft behavior is preserved. Uploads happen immediately and are not automatically deleted when a draft or post is removed; administrators must review and remove orphaned files using Storage, not SQL row deletion. Previously downloaded images cannot be recalled. Test guest, pending, approved and suspended account access before production use. No new npm dependencies are required.

### Member notifications
Apply `supabase/migrations/202611260010_notifications.sql` after the image migration. The main-page Notifications button shows an exact unread count (99+ visually), refreshed every 15 seconds while visible and on focus. New comments notify the post author and direct parent-comment author, excluding self-notifications and deduplicating overlapping recipients. The inbox displays the latest 50 notifications; opening it does not mark items read. Members can mark individual items or all items up to the latest displayed notification as read. Clicking a notification opens its discussion. RLS restricts visibility to approved recipients and hides notifications for removed content; permanent deletion cascades. No historical notifications are generated. Vote rows remain protected; the post vote score now has an approved-member-only hover disclosure listing upvoters and downvoters. Comment voter identities remain private. No email or push delivery is included.

### Icon-based Markdown editor

Install the new dependency with `npm install`. Both post forms use `@uiw/react-md-editor` for its compact icon toolbar and Markdown input. The Preview tab continues to use TopGroup’s authenticated image renderer. The table and image buttons retain TopGroup's configurable table insertion and private uploads. No new database migration is required; the existing post-images migration is still required.

### Visual post editor
Run `npm install` after this update. Tiptap replaces the raw Markdown textarea and separate Preview tab with a visual editor. The toolbar formats the live document; tables and checklists are editable inline. Existing posts/drafts are parsed as Markdown and saved back as Markdown (the conversion may normalize Markdown syntax). The editor uses the same authenticated image renderer as published posts; external embedded images are not loaded. Uploads, paste/drop, draft storage and membership checks remain unchanged. No database migration is needed. Before production, test existing Markdown round trips, particularly nested lists, tables, links, line breaks, code blocks and private images; Markdown cannot preserve every possible rich-text layout. Check cursor/selection, undo, draft discard and failed uploads in a browser.

### Administrator announcements
Apply `supabase/migrations/202611260011_admin_notifications.sql` after the notifications migration. Active administrators can open Admin → Notifications, choose all active approved members, selected members, or staff, enter a title and message, optionally add an HTTPS URL or local path, and send. The member inbox and unread badge refresh on the existing polling schedule. Messages without a link can be marked as read explicitly. History shows current delivered/read counts (records removed by account deletion no longer count); withdrawing removes the announcement from recipient inboxes. Pending and suspended accounts are excluded from new sends. Announcements are not sent retroactively to newly approved members. No email or push delivery is included.

### Performance update
Apply `supabase/migrations/202611260012_performance.sql` before deploying this version. It adds a membership-checked `community_page` RPC and targeted indexes. The feed returns 30 posts per page with exact discussion counts, no post bodies or comment bodies until a discussion is opened, and only relevant authors and vote aggregates. Search is debounced by 300 ms and retains case-insensitive substring matching over title, body and URL. Hot and top sorting now cover all matching posts, not just the latest 200; they still calculate scores at query time. Discussion loading starts at 100 comments and expands in increments of 100 (maximum 10,000 displayed); loading more fetches the expanded prefix again to keep the comment tree intact. Offset pagination can shift as concurrent posts or votes arrive. All tags are still fetched for the filter. Polling for membership and notifications pauses in hidden tabs, and closed notification dialogs fetch only the unread count. Markdown rendering is memoized. Existing access rules are preserved; the feed RPC explicitly verifies approval before reading private records and only returns the caller's own vote value and saved state.

Verify with two approved users and one pending user: compare feed counts with discussion counts, test all feed modes and tag/search combinations, navigate past the first page, open an older post directly, expand a long thread, vote/comment/save/report, check notification badge and inbox, revoke approval and verify the RPC denies access. Test both `npm run typecheck` and `npm run build`. Compare browser network payloads and query plans with representative data before claiming production speedups.


## Admin dashboard and homepage navigation update

This update adds a staff-only user directory that includes authentication email addresses, consolidates per-user and tag actions into dropdown menus, and moves homepage navigation/account links into one menu while keeping the notification bell icon separate.

Moderators receive the same administrative capabilities as administrators. Their stored role remains `moderator`; the existing self-role-change safeguard remains in place.

Before deploying, apply the migration:

```text
supabase/migrations/202612120001_staff_permissions_and_directory.sql
```

The migration grants staff-only access to the paginated `staff_user_directory` RPC and updates the administrative RPC authorization checks. Email addresses are read from `auth.users` only inside this security-definer function and are returned only to active, approved administrators or moderators.


### Community enhancements (preserve content, pins, comments, voting, support and inbox cleanup)
Apply `supabase/migrations/202612130001_community_enhancements.sql` after migration `202612120001_staff_permissions_and_directory.sql`. Back up the database first. Permanent user deletion now removes the auth/profile account while preserving authored posts and comments; their `user_id` becomes NULL and the UI labels the author “deleted user”. Votes, bookmarks and reports submitted by the deleted user are removed. Reports submitted by other members about retained posts/comments remain. Explicit permanent post/comment purge remains available for content staff first removed.

Staff can pin/unpin live posts from Admin → Posts; the five most recently pinned posts appear in the homepage right rail. Approved members can hover/focus a post's vote score to see the upvoter and downvoter names; the raw votes table remains inaccessible. Comment editing now uses an inline Write/Preview editor with Markdown toolbar actions, character count, Ctrl+Enter save and Escape cancel. Members can send private support requests from the account menu; staff can review the queue and update its status. Members can delete individual inbox notifications, load older notifications in batches, and remove items without withdrawing an announcement for other recipients. Test all of these flows with separate approved member and staff accounts after applying the migration.


## Performance and interface refinements

For the latest TopGroup update, apply `supabase/migrations/202612130003_backend_performance.sql` after `202612130002_notification_bulk_delete.sql`. It adds targeted indexes for member activity and staff lists, a single-call `staff_dashboard_counts()` RPC, a bulk-read notification RPC, and a set-based `community_page()` implementation that aggregates vote totals and comment counts for the requested page rather than issuing correlated per-post lookups.

The staff dashboard now retrieves its five summary counts in one backend request and requests only the columns needed for each table. Notifications use 50-item pagination; periodic refresh checks only the unread count every 30 seconds, while the list is fetched when the dialog opens, the page changes, or the member performs an action. Admin notification recipient search is also paginated. Feed mutations update the local view after the specific write instead of reloading the entire feed where the changed data is already known.

Authentication and membership rechecks run less frequently (60 seconds) and when the browser regains focus or visibility. Supabase RLS and protected RPC checks remain the security boundary; client-side checks are not a substitute for database authorization. Dropdown panels (account menu, staff actions and tag picker) are overlays and should not change row height or surrounding layout. List pages use 50-item or 30-item pagination controls. Nested comment threads retain progressive loading so parent/reply relationships are not split across unrelated pages.

The UI uses compact icon-first action buttons with accessible labels and tooltips where practical. Verify keyboard focus, screen-reader labels, small-screen layout and dropdown stacking in a real browser. The migration and frontend changes have not been tested against a live Supabase project in this environment.


## Pinned posts sidebar

The homepage pinned-post rail displays every active pinned post, ordered by most recently pinned first. The sidebar has a fixed height; only its list scrolls vertically, so a growing number of pinned posts does not increase the sidebar height or push the main feed down. On narrow screens the pinned section remains fixed-height and independently scrollable above the feed. A partial index supports the pinned-post ordering query.

## URL-driven post pagination

The homepage feed uses 20 posts per Supabase request. The current one-based page is always reflected in the URL as `?page=N`; tag (`tag`), sorting mode (`mode`), search (`q`), and opened post (`story`) parameters are preserved when navigating. Browser Back/Forward and direct links restore the corresponding page and filters. Changing the tag or sorting mode resets the feed to page 1; search changes are debounced and also reset to page 1.

The `community_page` RPC returns 20 posts plus one lookahead row and a `total_count` in the same request. This supports numbered pagination without a separate count request. The pager displays up to seven numbered buttons: first, last, current, and the two nearest pages on either side. At the edges, remaining slots are filled toward the beginning or end; near the last page it keeps page 2 visible after page 1 (for example, page 49 of 50 shows `1 2 … 46 47 48 49 50`). Ellipses represent skipped ranges and are not counted as numbered buttons. When fewer than seven pages exist, every page is shown.
