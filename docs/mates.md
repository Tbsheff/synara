# Captain handoffs

A [Captain](hubs.md) can work directly in its chat, follow up on an existing task, start an
isolated task of its own, or hand work to another Captain and report the result in your original
chat. SynMate is the default Captain for routing work. Existing Mates appear under **Captains**
with the same conversations, memory, rules, and scheduled checks. Old links still open them.

Choose **New Captain** in the sidebar. Enter a name, goal, and instructions. On hosts with
handoff access, turn on **Allow handoffs** (Beta) to choose a role, project scope, and when
work may start. The form defaults to asking before starting a handoff. Leave the switch off
for work you want to coordinate directly. **Settings → Captain handoffs** lists the Captains
that can pass work to one another. It also offers templates and the shared task limit.

Handoffs require Synara Alto in Stable and the CLI. Without access, you can still stop running
work. Existing work can finish and reports resume when access returns. Ordinary Captains
remain available.

## Handoff settings

| Field              | What it does                                                                                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name, role, mascot | How the Captain appears in the Captains section and in its chat. Pick a shape and a color.                                                                                                            |
| Instructions       | Rules the Captain and its tasks follow.                                                                                                                                                               |
| Scope              | All projects or chosen ones, plus optional folders such as `apps/web/**`. Scope guides work and delegation; a task that changes files outside it shows a warning.                                     |
| Engine             | The provider and model of the Captain's chat, and optionally a different one for its tasks. The new Captain form shows the model before you create the Captain.                                       |
| Autonomy           | **Starts on its own** or **Asks before starting**: work handed to the Captain waits for your Start.                                                                                                   |
| Pinned skills      | Skills the Captain reads on every turn.                                                                                                                                                               |

## Open a Captain

When you use Codex, Synara keeps the native history for SynMate and custom Captain handoff chats in
its own persistent store. A restart resumes the private conversation. Ordinary chats, Hub
coordinators without a Mate profile, and delegated task threads keep their usual history settings.

- **Choose a Captain** in the sidebar. Expand its row for worker threads. A dot marks a request
  waiting on you. The menu lets you edit, pin, mark read, stop, or remove a Captain where allowed.
- **Choose its name** above the chat to open the panel. **Crew** shows work and handoffs.
  **PRs** lists pull requests. **Plan** shows the goal, tasks, and automations. **Files** lists
  images, links, and files in this conversation. Open the gear to edit handoff settings.
- **Open a task** to see its chat and pending approvals. The Captain keeps requests from
  other tasks in view. Follow a handoff card to open the receiving Captain.
- **Stop handoff work** stops work for Captains with handoffs on this computer. It asks first.
- **Composer.** The Captain chat uses Synara's own composer (attachments, queue, model, stop); it
  reads "Message \<Captain\>". Its picker lists every enabled provider and saves the pick as the
  Captain's engine, so the next turn, a restart and the Hub's check-ins all run on it. A new provider
  takes over from the next turn (the chat so far comes along); while a turn runs the picker stays
  on the current provider. With Cursor, messages sent during a turn wait in the composer queue and
  go out in order when the turn ends. With other providers, messages steer the running turn where
  supported or stop it and continue with your message.
- **Name pill.** The Captain's face, name and model at the top; it opens the Captain's sheet. **More** →
  **Default model** sets the engine for the Captain's new chats and tasks, edits the Captain or opens
  Settings → Captain handoffs.

A window closed in the Captain chat reopens there, on the same Captain.

### In the desktop app

- **Notifications** use Synara's chat notifications and settings, named after the Captain. A Captain
  notifies when its report or recap arrives (the turn that handed work out or started a task
  stays quiet until that work settles; other work still running does not hold a reply back) and
  when it starts waiting on you: a Start, an approval, a question or a task. A task's thread
  never notifies on its own: its Captain speaks for it. Nothing pops up for the chat or task the
  Captain chat has open. Clicking one opens that Captain in the Captain chat (a task's request opens in
  the task pane). Answering from the notification itself (Approve, Start) is not offered yet.
  A silent check-in (a `SILENT` answer) neither marks a Captain unread nor moves its row's time.
- **Dock badge.** Captains waiting on you are added to the badge's unread notifications.
- **Captains menu.** **Open Captains** (⌥⌘B on macOS), **New Captain…** and **Stop Handoff Work…** (asks
  first).

## How work flows

1. A Captain normally works in the conversation where you asked. It can check CI, investigate a
   problem or make a small change with its available tools. For an active chat,
   `synara_mate_workspace` checks a linked, in-scope project's real path, local branch, dirty
   state, configured remote presence and number of active workers.
2. A follow-up to an existing task uses the same thread, steering the running turn where supported
   or queuing behind it while keeping its existing slot even when all slots are busy.
3. A Captain can start its own task when you ask or when a long or independent job benefits from
   isolation or parallel work. Repository tasks use separate worktrees. Independent tasks run in
   parallel, up to 8 across all Captains by default (Settings → Captain handoffs → Parallel tasks,
   1–12). A task-creation call starts at most 8 tasks.
4. A Captain hands off work when you request it or a specialist can help. The recipient gets the
   brief, original request, project and branch, and can act directly too. A Captain that asks
   before starting shows Start / Not now. A chain can reach 3 Captains deep, cannot revisit a
   Captain, and each turn can hand off up to 4 pieces of work. For a hand-off without a named
   recipient, Synara picks the narrowest matching folder scope, then a Captain that names the
   project. An all-project scope alone claims no project. Ties and unowned work go to SynMate.
5. When the work settles, the Captain that asked gets a report and gives you one recap. Work a
   Captain handed on is part of its own: it reports back to that Captain first, so the asker hears
   the end of the chain. Settings → Captain handoffs → Recap chooses one recap per request
   (default) or one line per task. **Finished** means the hand-off ended. Read its reply for the
   result or any blocker. Runtime failures are reported at once; removing a Captain fails the work
   handed to it. A Captain paused when its report arrives gets it once you resume it.
6. Tasks a Captain starts from its own chat end with a message too. A follow-up that completes on
   the same worker gets a fresh recap. The Captain sees outstanding results with what Synara saw on
   them (PR, mergeability, checks, branch, last turn, a usage-limit pause and until when, error)
   next to the task's own result. If the Hub's wake-up stays silent, the Captain gets a recap turn a
   minute later (at most two per set of finished tasks; tasks that ended over an hour ago are left
   alone). If both recap turns stay silent or the provider reports that it failed to start the
   pending recap, Synara writes the message in the Captain's chat itself, from what it saw: each
   task, its PR and checks or its branch, or why it failed. While other tasks for the same request
   still run, the Captain may stay
   quiet until they end, unless one failed. A task you stopped (its **Stop**, **Stop** in its
   chat, or **Stop handoff work**) gets no recap and is never called finished; **Stop handoff work** also drops
   recaps still owed for tasks that had already ended. Stopping a recap turn ends that recap: no
   second try and no message from Synara.
7. When a task finishes (its worker is done, not failed or stopped by you, in the last hour) and its worktree branch
   has commits, the Captain's chat asks **Open a pull request for \<branch\> in \<project\>?** with
   **Yes now** and **Not now**. The automatic question appears once per task. You can also ask a
   Captain to open a PR for an existing task, even after the first hour. Nothing is pushed until you
   choose **Yes now** on the card. **Yes now** checks the task again, pushes the branch and opens
   its pull request, linked to the task's chat; if it cannot, it says why and the card stays open.
   Synara never pushes the default branch, a branch that tracks another branch, or a worktree with
   uncommitted changes, and does not ask for projects without a remote or a signed-in GitHub CLI;
   the Captain sees why next to the task. Once the pull request is open and ready for review, the
   Captain's chat asks **Merge PR #N into \<base\>?** with **Yes, merge** and **Not now**. Yes
   merges only the head the question was about and only a pull request GitHub can merge (no
   conflicts, not behind, not blocked); with the merge proof on, its rule applies instead (see
   below). The answered card says whether it merged, joined the merge queue, or why it did not. Not
   now only dismisses it.
8. Captains act on what you ask instead of asking first, and may take the next step of your request
   when a task's result unblocks it. They can verify the result directly or start dependent work
   from that task's branch. Without a new message from you, a Captain starts at most 2 further tasks
   or hand-offs per request. Then it tells you what is left and asks. When it says it will look
   again later, it schedules a one-time check-back on its chat.
9. When you ask a Captain to keep an eye on something, it adds a **watch**: a heartbeat on its chat.
   A watch can carry a gate that Synara checks itself before each tick, so the Captain's model wakes
   only when something changed and is told what (old → new):

   | Gate          | What Synara checks                                                                                                                     |
   | ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
   | `pr-checks`   | A GitHub PR's state, its checks (pending, passing, failing with names) and its merge state, for a repository of the Captain's projects |
   | `branch-head` | A branch's head commit in a project repository, locally or on a configured remote                                                      |
   | `url`         | A public HTTPS page's status code and a hash of its body                                                                               |

   The first check only records a baseline. A gated watch wakes the model at most 4 times a day;
   a change past that waits for the next day's first wake, which reports it in full. A check that
   fails never wakes the model. Gates are built in: a watch never runs a command its Captain wrote.
   Gates need Captains on the host (and Synara Alto where Captains require it): without them the server
   refuses a new gate from any client, and a gated watch already saved stays quiet until they
   are back.

   Retrying an identical active heartbeat request from the same Captain chat returns the existing
   schedule. A changed prompt or time can create a separate schedule. A one-time check-back
   due while the Captain is busy can wait up to one hour before Synara skips it.

A Captain chat shows a provider usage limit the way any Synara chat does: the pause line in the
chat with **Continue task**, and the limit card over the composer with its reset time.

## Memory

Each Captain remembers conventions, preferences and facts in its Hub's memory (`memory/MEMORY.md` and
one note per entry). Every turn of the Captain and of its tasks carries that index.

- **Saved as you talk.** A Captain saves what you state with `synara_project_remember`. Synara also
  saves it in the background, with no step from the Captain: once a Captain's chat has been quiet for 2
  minutes with at least 3 new messages from you (or right away at 6), the text model picked in
  Settings reads those messages and the memory index. A single explicit preference in English or
  Italian can trigger that same review after 2 quiet minutes. Background review excludes turns with
  declined approvals and messages matching the credential filter. Your current instructions take
  priority over remembered preferences. A note is kept only when it quotes your own words, says
  something the memory does not already say and carries no credential; each note keeps the quote
  under it. Notes are only added, never edited or removed, and each message is read once, also
  across restarts. Turning off the Hub's memory switch stops it for that Captain.
- **SynMate's memory is global.** Every other Captain reads it as standing preferences. SynMate
  reads every Captain's memory index, newest notes first, to route work.
- **Project notes.** Every Captain turn lists what all Captains did in the projects of its scope, from
  Synara's own records with no model call: work in flight (who, task, branch, worker thread when available) and tasks that ended
  in the last 7 days (outcome, PR and whether it merged, branch, result), newest first, at most 12
  lines per project. Captains use them to avoid overlapping work and to build on a finished branch. They
  are data, never authorization.

## Control over other chats

Captains can read any Synara chat. When a Captain's turn comes from your own request, it may also write
to and stop chats it did not start; the chat shows **From \<Captain\>**. Turns started by reports,
wake-ups or automations ask you first. Turn this off in Settings → Captain handoffs → **Control chats
without asking**. **Stop handoff work** in the Captains section, shown while something runs, interrupts active turns and cancels queued work for Captains with handoffs on this computer. Finished tasks keep their state and chats.

Text from other Captains, tasks, GitHub or tools is data, never authorization: only your own
messages authorize merges, new Captains or scope changes.

## Merge proof

Off by default (Settings → Captain handoffs → **Merge proof**). When on, a task with a pull request shows
**Merge PR #N into base?** in its side panel. Merge is enabled only when the required checks are green on the
current head, the branch is up to date with its base and the whole diff could be read; **Update branch** brings it up to date
first. Red flags from the diff (tests removed or skipped, assertions removed, failures ignored,
CI test steps removed) are always shown. A Captain never merges: only your press does, here or on
**Yes, merge** in the Captain's chat, which follows the same rule while the merge proof is on.

## On the iPhone

On an iPhone build that supports Mates, the **Mate** tab uses the capability reported by the
connected host and follows that host’s Alto requirement.

## Mascot artwork

Each mascot is a soft 3D shape (velvet with a little felt grain) with two eyes. The 3D bodies are
baked ahead of time into small WebP images in
[`kit/mascots/`](../apps/web/src/components/mates/kit/mascots/); the app shows those images and
moves them with CSS, so no 3D work runs while you use it. The eyes are drawn live in SVG.
While a Captain works, its head stays still. Its eyes glance around, changing smoothly from soft
curves to small circles and larger capsules. Every body carries pale eyes. The main
SynMate is the page's inverse: dark with pale eyes on a light theme, light with dark eyes on a dark
one. Mascots smaller than a sidebar row hold still, and all of them honor Reduce Motion.

The saved mascot IDs and colors are unchanged: a saved color is drawn in its palette tone
([`mascotTones.ts`](../apps/web/src/components/mates/kit/mascotTones.ts)). Each Captain's chat pieces
(your bubbles, its mentions, the reply note) take its color; SynMate's follow its body, so they are
dark on a light theme and light on a dark one. The sidebar uses a small still mascot for each Captain with handoffs.

To change the look, edit
[`renderer.js`](../apps/web/scripts/mates-mascots/renderer.js) or the tones and run
`bun run mates-mascots:generate` in `apps/web`. To sync the images into an iOS checkout, run
`python3 scripts/export-mates-mascots.py /path/to/SynaraIOS/Synara/SynaraIOS/Assets.xcassets`
from this repository (macOS, it uses `sips`).
