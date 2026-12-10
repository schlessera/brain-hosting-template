# Google data on this host: privacy and Limited Use

> **Template.** Copy this page into the place your host publishes it (a page in
> the app, or a website that belongs to your host), replace every
> `<PLACEHOLDER>`, and delete this box and the notes in square brackets. It
> describes what brain-kit does with Gmail data at the version it was written
> for; check it against
> [brain-kit's Google guide](https://github.com/schlessera/brain-kit/blob/c371e2b2829498c32648163e9e2dc019964069ce/docs/hosting/google.md)
> for the version you run. **This is not legal advice.** Whether this page
> meets the law where you and your users are, and Google's terms for your
> client, is yours to decide.

Google's [API Terms](https://developers.google.com/terms) say "You will provide
and adhere to a privacy policy for your API Client", and the
[Workspace API user data policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy)
asks for a Limited Use statement "in your application or on a website
belonging to your web-service or application". This page is both, for one
host.

---

# Privacy and Google data on `<HOST NAME>`

Effective `<EFFECTIVE DATE>`. Operated by `<OPERATOR NAME>`. Questions and
requests: `<CONTACT ADDRESS>`.

`<HOST NAME>` runs brain-kit, a personal knowledge base that a coding agent
operates. It can connect one Google account, `<GOOGLE ACCOUNT>`, and read and
change its Gmail on that account owner's request. Only the account's owner uses
it.

## Limited Use

The use of information received from Google Workspace scopes will adhere to the
Google User Data Policy, including the Limited Use requirements.

Google data is used only to do what the owner asks in a conversation. It is not
used for advertising, not used to train any model, not sold, and not shown to
anyone else. It is passed on only to the providers listed below, to run the
conversation the owner started, and only after the owner confirmed each of them.

## What the host asks Google for

- Read access to Gmail (`gmail.readonly`).
- The account's address (`openid`, `email`), to know which account is
  connected.
- `[Only if you connected with --write:]` Changes to Gmail
  (`gmail.modify`): labels, drafts, sending and moving mail to the trash. No
  permanent delete, and no access to filters, forwarding or delegates.

Every send and every trash is shown to the owner, exactly, and waits for the
owner's approval each time. A trash cannot be undone by this host.

## What the host keeps, and for how long

Everything below is on `<HOST NAME>`'s own disk, `<ENCRYPTION AT REST>`.

| What | Holds | How long |
| --- | --- | --- |
| Conversations | Every Gmail result the model received, and what it wrote from it | Until the owner deletes the conversation; no automatic expiry |
| Marks on conversations | Which conversations hold Google data; no content. A conversation handed off from another carries its marks | As long as the conversation |
| Activity | No Gmail content from the Google tools themselves; other tools' records, which the model may have written from mail | Google tool records at most 30 days; the rest `<ACTIVITY RETENTION>` |
| Governance log | Audit lines without mail content; for each change to Gmail, the message and draft ids it acted on and, for a send, a digest | `<GOVERNANCE LOG RETENTION>` |
| Approval records | Google's approval prompts the host answered; the subject, sender and date of up to 1,000 mails per conversation | As long as the conversation |
| Copy check | Hashes of mail ids and of mail text, used to stop whole mails being copied into notes; no text; at most 1,000 mails per conversation. A conversation handed off from another carries its record | As long as the conversation |
| Session permissions | What the owner allowed for the rest of a conversation | At most 24 hours |
| Undo records | How to undo a change; for a draft update, the draft's previous text | Seven days, removed within the hour after; a change whose outcome is unknown is kept until disconnect, and one still running until it settles |
| Standing approvals and send digests | Changes the owner allowed for good; a digest of each sent message, so it is never sent twice | Until the owner revokes them, or until disconnect |
| Provider confirmations | Which providers the owner confirmed do not train on their data, for which Google account | Until the owner withdraws them in Settings, or until disconnect |
| The Google credential | An encrypted refresh token for the account; access tokens only in memory | Until disconnect |
| Notes | The owner's own notes: facts, summaries, short quotes, a line naming the mail. A whole mail only when the owner asked for it and approved it | The notes' git history, which is kept |

## Who receives Google data

Google data goes to the owner's own screen and to the providers below, and to
no one else. Each receives it only after the owner confirmed, for that provider
and that Google account, that the provider does not train on their data: a
model provider on a warning shown in the conversation, a voice provider in the
app's Settings. The host cannot check a provider's settings; the owner's
confirmation is a statement the owner makes. No other model the host uses
receives Google data.

| Provider | What it receives | Its data-use terms |
| --- | --- | --- |
| `<MODEL PROVIDER>` `[for example: the provider behind your Claude or pi backend, and whether it runs on a subscription or an API key]` | The conversation, including the Gmail results in it | `<LINK TO ITS TERMS>` |
| `<MODEL PROVIDER 2, or delete this row>` | The same | `<LINK TO ITS TERMS>` |
| `[If you offer voice:]` OpenAI GPT-Live | A voice conversation's text, including the Gmail results in it, only once the owner confirmed it in Settings for the connected account; until then, none of the conversation's Google data | `<LINK TO ITS TERMS>` |
| `[If you offer voice:]` Google Gemini Live | The same | `<LINK TO ITS TERMS>` |

`[Keep a voice row only if your host offers that voice provider. A voice
provider receives Google data only once the owner confirmed it in Settings ›
Accounts › Google, for the account the host's policy names.]`

## Disconnecting

The owner disconnects Google at any time, from the app's Settings, after
reviewing every conversation it will delete. Disconnecting:

1. stops every Google request at once, and keeps Google stopped across restarts
   until the owner connects again;
2. revokes the host's access at Google;
3. deletes the encrypted credential;
4. deletes the host's Google records: session permissions, approval records,
   copy checks, undo records, standing approvals, send digests, provider
   confirmations and the Google audit lines (a kept conversation keeps its own
   approval records and copy checks);
5. deletes every conversation that holds Google data, except the ones the owner
   chooses to keep.

Disconnecting cannot reach:

- **Conversations the owner keeps.** The owner chooses this per conversation. A
  kept conversation still holds its Google data, and the host says so.
- **Notes and their git history.** A whole mail the owner asked to put in a
  note, and approved, is committed and pushed, and stays in git history.
- **Copies the providers above received.**
- **Backups and exports.** `<BACKUP RETENTION: how long your backups keep data,
  and where they are>`.
- **Records the host keeps independently**: the Activity records of other tools
  and the Gmail ids in the governance log.
- **Copies on the owner's devices**, until they reconnect.
- **Approval rules saved on the Google account** itself, and the access, if
  Google could not be reached. The owner removes those in the Google account's
  settings.

To ask for any of this, or for a copy of what the host holds, write to
`<CONTACT ADDRESS>`.

## Changes

`<HOST NAME>` updates this page when what it keeps or who receives data
changes, and dates each version.
