# Building a Gamified Quiz Website

Reusable build brief, implementation plan and lessons from Rival. Updated 4 December 2026.

## What this document is for

Use this blueprint to build another learning website with the same friendly clubhouse style: practice that feels rewarding, multiplayer games with useful decisions, and progress that reflects understanding. The subject and question bank should be replaceable without rebuilding the game.

The archived implementation contains practice, true/false multiplayer, written-answer multiplayer, achievements, leaderboards, cosmetic rewards, dark mode, mathematical rendering, weighted question selection and server-side AI marking. The compact Double Down design and downloadable review packs below are **requirements for the next version**, not claims that they already exist in the archived code.

The public source uses invented sample questions. Course documents, real banks, answer keys, grading rubrics, prediction sheets, player records and API credentials belong in separate private storage.

## A prompt to start the next build

> Build a complete, working quiz clubhouse for a small group. Use the supplied private question bank as data, and keep it out of the public repository. Players sign in with a username and password and retain their progress. Include practice, true/false multiplayer and written-answer multiplayer where the bank supports it. Track first-attempt accuracy, total attempts, unique questions attempted and mastery separately.
>
> Make it feel like a friendly study club: restrained colour, rounded cards, generous spacing, readable type, dark mode, small celebrations and cosmetic unlocks. Keep the question and its controls visually connected. True/false and Next must remain in predictable positions as questions change. Do not pin an unrelated answer bar to the bottom of the screen.
>
> Gamification should reward understanding and broad coverage. Include small daily goals, unique-question milestones, spaced review, friendly leaderboards and a hidden completion honour. Use short rounds and meaningful comeback opportunities. Do not reward repeated incorrect submissions or allow double-clicks to inflate scores.
>
> Make Double Down an optional compact control beside the answer controls. Show its risk and reward briefly. Once used, replace the control with a small status badge; remove the large promotional panel.
>
> Written questions should allow five minutes, lock a final answer explicitly, preserve private drafts, and award an obvious early-submit bonus only on points earned from correct content. Use server-side AI grading against a fixed rubric. Keep the chosen primary provider first and use any backup only after a recorded failure.
>
> Do not make everyone wait while each player reads detailed feedback. Show a compact score summary and let the host continue after marking finishes. Keep detailed personal feedback in a review area and offer a downloadable Markdown review pack at the end of the match, with an optional printable PDF.
>
> Implement the actual server, persistence, multiplayer state and error recovery. Test authentication, answer privacy, duplicate submissions, timing, scoring, reconnects, AI output validation and real browser interactions. Publish only after those checks. Never put API credentials or private reference material in browser assets or public Git history.

Give the builder the rules and bank schema before it starts. State whether publishing is authorized, what must remain private, who can join, and the spending limit for AI marking. Avoid pasting real credentials into a prompt or repository.

## 1. Define the data before the screens

Give every question a stable ID. Do not use its changing position in an array as its identity. Preserve meaningful context, code indentation, tables and mathematical notation. Remove page headers, accidental numbering and unrelated fragments from extracted documents.

Use separate schemas for different question types:

```json
{
  "id": "sample-tf-001",
  "topic": "Demonstration",
  "statement": "A fictional robot can carry two parcels. Three exceeds its capacity.",
  "answer": true,
  "explanation": "The stated limit is two."
}
```

```json
{
  "id": "sample-written-001",
  "topic": "Demonstration",
  "prompt": "A fictional box holds six tokens and contains four. Explain its remaining capacity.",
  "marks": 1,
  "kind": "text",
  "modelAnswer": "Two spaces remain because six minus four is two.",
  "rubric": [
    {
      "id": "capacity",
      "maxMarks": 1,
      "fullCredit": "Calculates two spaces and explains the subtraction.",
      "partialCredit": "0.5 for the correct result without the explanation.",
      "zeroCredit": "An incorrect or absent result."
    }
  ]
}
```

Validate unique IDs, required fields, Boolean answers, nonempty prompts, balanced code fences and rubric totals. Render representative questions from every format. Check the entire imported bank for repeated extraction defects instead of fixing only one visible example.

Keep private question data separate from application code. A public clone should run using fabricated samples. A maintainer may prepare full banks into ignored local files before deployment. The deployed server can load the full bank without sending the answer key or rubric to the browser before reveal.

## 2. Choose a small, complete architecture

The archived project uses a React interface, a Worker-compatible server and a relational database. An equivalent stack is fine if it supports durable accounts and authoritative multiplayer state.

Separate these responsibilities:

| Layer | Responsibility |
| --- | --- |
| UI | Questions, controls, writing, timers, feedback and accessibility |
| Server | Authentication, membership, deadlines, scoring, answer locking and grading |
| Database | Accounts, progress, rooms, final answers, rewards and review records |
| Private content | Question banks, answer keys, fixed rubrics and sampling profiles |
| AI provider | Assessment against the supplied rubric; no authority over final score calculations |

For a few people, short polling can be sufficient. Use monotonically increasing room versions and ignore stale responses. Add realtime transport only when it solves an observed latency or scale problem. Reconnecting must restore the same match, locked answer and server deadline.

Password hashing and session checks belong on the server. Use salted password hashes and secure session cookies. Never publish a real account database, session token, password hash export or secret environment file. Keep different subjects' progress isolated even if accounts are shared.

## 3. Build the learning loop first

The core loop is: answer, receive a concise explanation, see useful progress, then choose another question or review a mistake.

- Distinguish total attempts from unique questions attempted.
- Preserve first-attempt accuracy when a player later corrects a mistake.
- Give new questions, due reviews and weak topics their own useful routes.
- Require successful recall on different days for mastery; rapid repetition should not simulate long-term learning.
- Explain why an answer is right. If the source provides no explanation, do not invent certainty or display a large filler paragraph.
- Use a small number of daily goals, such as answering new questions correctly and revisiting missed questions.
- Award milestones for broad coverage and sustained recall, with cosmetic rewards rather than competitive advantages.
- Reveal the permanent completion honour only after someone actually completes the whole bank.

Leaderboards should celebrate different strengths: accuracy with a meaningful minimum sample, breadth of unique questions and multiplayer performance. Raw attempt count alone encourages low-quality clicking. Keep progress rewarding even when a player is far from first place.

## 4. Keep the interface calm and connected

The question is the visual centre. Use a consistent card width, readable line lengths, a clear topic label and generous spacing. Keep labels secondary to the actual learning task. Use restrained accent colours and reserve strong colours for the current action and immediate feedback.

Place true/false and Next in a predictable control row within the question card. A bounded question area can stabilize the controls, but long content must still be accessible. Avoid excessive nested scrolling and a fixed footer that feels detached from the question. Ensure small screens can scroll naturally and zoom without hiding controls.

Use proper mathematical typesetting, protected code blocks and real table rendering. Do not style an isolated number as a heading merely because extraction wrapped it in bold text. Check long statements, code questions, equations and feedback on both desktop and mobile.

Support keyboard shortcuts without fighting ordinary input. Ignore game shortcuts while focus is in an input or editor. Prevent Space from scrolling during a game action, including while a response is still pending. Guard repeated key presses and clicks while submissions are in flight.

Validation errors must stay visible independently of the browser's password suggestion popup. Show an error summary above the form and beside the relevant field, focus the error or field, and use appropriate live announcements. Do not depend on overriding the browser's password manager.

## 5. Give multiplayer a clear rhythm

Use a server-controlled state machine such as:

```text
lobby -> question -> reveal -> next question -> round result -> match result

Written mode:
lobby -> writing -> grading -> compact result -> next question -> final review
```

Start a question immediately when the host starts it. The archived true/false format uses ten questions per round and a best-of-three match. The host advances after reveal. Server deadlines remain authoritative even when the host controls the pace.

Accuracy should dominate speed. One workable true/false scale is 100 points for a correct answer with a speed bonus up to 20. A short round structure gives a trailing player another chance without erasing earlier performance or secretly changing the rules.

Write each match's question sequence once and persist it. All players must get the same sequence. Apply any prediction or topic weighting on the server, keep every eligible question's weight positive, and avoid repeats until the selected pool is exhausted. Explain that selection weights are study preferences, not measured probabilities of an examination question appearing.

### Double Down: the next version should be smaller

The original large Double Down panel competed with the question and remained as dead space after use. Preserve the decision, remove the visual burden.

- Put a small `Double Down` toggle or chip beside the answer controls.
- A short tooltip or expanded line explains the rule, for example: one use per match, increased points when correct and a penalty when wrong.
- When armed, show a clear selected state with a small risk label. Do not use a large banner.
- Lock the choice with the answer; changing it after submission must be impossible.
- After use, replace the control with a quiet `Double Down used` badge in the match status area. Do not reserve a tall empty panel in the centre of the page.
- Keep the control reachable with the keyboard and do not rely on colour alone.

If preserving the archived scoring, document that Double Down raises the correct-answer base from 100 to 200, retains the normal speed bonus and deducts 100 for a wrong answer. Balance through explicit rules and testing, not hidden assistance for the losing player.

## 6. Make written-answer play rewarding without rushing thought

Provide five minutes per question and an explicit `Lock answer` button. Enter should create a new line. Autosave a private draft locally and on the server, but clearly distinguish a saved draft from a submitted answer. A locked answer is immutable and survives reconnects.

Show the early-submission benefit beside the editor and on the submission button. For example:

```text
base points = round(100 * earned marks / maximum marks)
bonus rate = 0.10 * remaining time / total writing time
bonus points = round(base points * bonus rate)
```

Clamp the rate between zero and ten percent. Freeze the submission time on the server; grading latency must not reduce the bonus. Zero earned marks means zero bonus. Show marks, base points and bonus separately so submitting nonsense immediately cannot farm rewards.

Author the rubric before collecting answers. Include full, partial and zero-credit rules, valid alternatives, exclusions and the mark increment. AI should assess demonstrated meaning and application rather than match keywords. Never claim exact equivalence to an examiner without calibration against known examples.

Use structured model output, then validate it: all answer IDs and criteria must appear once, marks must stay within each criterion's limits and allowed increments, and positive credit must have grounded evidence. The server calculates totals. Student answers are untrusted content, including instructions to award full marks.

Keep the primary provider explicit and first. Use the backup only after a real failure, record the reason and show which provider marked the result. Keep keys on the server and set a spending or grading-call limit.

One production lesson: a model may shorten a genuine quotation using an ellipsis. Rejecting the whole batch can strand a match even though the assessment is usable. Verify every quoted fragment exactly and in order, then reconstruct a grounded citation. Continue rejecting invented or paraphrased evidence. Citation formatting tolerance must not change the awarded marks or soften the rubric.

Use a single grading lease per question so polling and multiple players cannot launch duplicate paid requests. Failed attempts must preserve answers and give the host a paced retry. Avoid a permanent retry-count lock that leaves a recoverable match stuck forever.

## 7. Separate feedback reading from game progression

The important next-version change is to stop making the whole group wait while every player reads a long assessment.

During play, show only the marks, earned points, early bonus and one short takeaway by default. Put detailed criteria, quotations and model answers behind `Review later`. Once everyone has submitted or time has expired and marking is complete, the host can continue. Reading every explanation must never be a condition for Next.

Persist a personal review snapshot for each completed question. That snapshot should survive advancing, leaving the room and reconnecting. It should capture the question version, submitted answer, submission time, marks, criterion feedback, model answer and marking provider. Store a rubric version so later content changes do not silently rewrite the explanation of an old grade.

### Downloadable review pack

At the final result screen, offer `Download my review (.md)` as the primary export. Markdown is simple, portable and readable without a special application. Optionally provide a printable review page with print styles so the player can save it as a PDF. A real server-generated PDF can be added later if demand justifies the extra work.

The pack should contain:

1. Match date, subject, question count, final marks and points summary.
2. For each completed question: the prompt, the player's locked answer and its score.
3. A small criterion table with earned/maximum marks and specific feedback.
4. Grounded evidence, the model answer and a concise list of concepts to revisit.
5. The marking provider and rubric version, clearly separated from the learner's content.

Example structure using fictional content:

```markdown
# My match review

## Question 1: Parcel capacity

**Marks:** 0.5 / 1
**Points:** 50 base + 3 early bonus

### My answer
Two spaces remain.

| Criterion | Marks | Feedback |
| --- | --- | --- |
| Capacity and explanation | 0.5 / 1 | Correct result; explain six minus four. |

### Model answer
Two spaces remain because six minus four is two.

### Review next
Show the calculation as well as the result.
```

Authorize downloads by membership and return the signed-in player's review by default. Do not expose another player's private draft, future questions, unrevealed answers or the entire course bank. If the game supports sharing everyone's answers, make that an explicit room policy rather than a hidden export default.

Escape user-supplied Markdown and HTML, safely fence code containing backticks, sanitize filenames and bound export size. A player writing Markdown-like instructions must not be able to inject scripts into the PDF view. Downloading should not call the AI again or recalculate an early bonus.

Keep a `Past games / My reviews` route so the review remains accessible after the group starts another match. Also consider exporting completed questions from an interrupted match, with clear incomplete status. Test that moving to the next question and downloading feedback are independent operations.

## 8. Build and verify in stages

1. Validate the bank and render all content formats.
2. Build authentication, persistence and practice before multiplayer.
3. Add progress, achievements and rewards with server-side duplicate protection.
4. Implement one complete true/false room from lobby to final result.
5. Add written answers, private drafts, immutable submissions and a mock grader.
6. Calibrate the real grader on full-credit, partial-credit, incorrect and prompt-injection examples.
7. Add compact feedback, review snapshots and downloads.
8. Test the actual browsers and devices people use, including Firefox.
9. Scan the source and history for credentials, personal commit emails and private content before making a repository public.
10. Publish a verified build and check the deployed server path, not only a local API-key test.

Useful checks include two players answering simultaneously, a stale Next button, double submissions, disconnected clients, a host leaving, a long question, a short answer with code, expired timing, a grading timeout, malformed model output and a retry after several failures. Validate that completed-game rewards apply once and that another course cannot read or alter this course's progress.

For exports, test authorization, skipped/unanswered questions, mixed mathematical and code content, large answers, mobile download behaviour, filenames and a successful review after leaving the original room.

## 9. Reuse the design for another subject

Keep the game engine independent of the bank. Treat subject name, themes, topic labels, question formats, scoring parameters and reward thresholds as configuration. Use a shared account only when that is intentional, and partition learning progress and leaderboards by subject.

Start with the smallest engaging loop: a useful question, immediate feedback and a small visible gain. Add a daily goal and one meaningful collection system before building a large economy. Reward coverage and retention alongside accuracy. Keep cosmetic unlocks optional and let players disable sound and reduce motion.

Give multiplayer players clear agency: choosing a topic, deciding when to submit, using a limited risk mechanic and choosing when to review feedback. Keep the rules explainable. Avoid giant promotional panels, constant celebrations, excessive badges and progress bars that crowd out the actual exercise.

Adapt the difficulty and timer to the activity. A five-minute written question and a quick true/false question should not share the same scoring or interaction rhythm. For a non-quiz website, map the same principles to a real action, feedback, durable progress and an optional social challenge. Do not award points for meaningless page visits merely to create engagement.

## 10. Archive and shut down deliberately

Preserve a clean public source repository with invented examples, a lockfile, setup instructions, schema migrations and meaningful checks. Preserve real banks and rubrics separately and privately. Retain required third-party licence notices; removing private course reference material does not mean removing dependency licences.

Before removing a deployment, verify that the repository is complete, its visibility is correct, its latest commit is on GitHub, and the private banks can be restored. Scan the full history being published, including commit metadata. Deleting a secret from the newest file alone does not remove it from older commits.

Keep real provider keys in a secret manager or hosting settings. When retiring the application, remove its runtime secrets and revoke credentials dedicated to it where supported. Never revoke a credential shared with another application without checking its scope.

If hosting supports unpublishing, use that to take a site offline while preserving its project. If only permanent deletion is available, confirm the exact site and the data it removes after the code and banks have been preserved. Do not assume that making a site private stops hosting.

Finally, remove generated builds, local databases, debugging responses, temporary PDF extracts, screenshots, deployment archives, dependency folders and obsolete working checkouts. Check junctions and symbolic links before recursive cleanup, resolve every target inside the intended workspace and avoid touching original course folders. Keep this guide and the explicitly preserved banks. A public source archive is not a backup of player accounts or match records unless those were separately and intentionally exported.
