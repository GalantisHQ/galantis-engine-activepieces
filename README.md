[![Galantis Engine for Activepieces](https://raw.githubusercontent.com/GalantisHQ/galantis-engine-activepieces/main/.github/cover.png)](https://www.galantis.com/engine/activepieces)

# Galantis Engine for Activepieces

[![npm version](https://img.shields.io/npm/v/@galantis/piece-galantis-engine?label=npm&color=143cff)](https://www.npmjs.com/package/@galantis/piece-galantis-engine) [![License: MIT](https://img.shields.io/badge/license-MIT-143cff)](LICENSE)

[Guide for Activepieces](https://www.galantis.com/engine/activepieces) · [Documentation](https://www.galantis.com/engine/docs) · [Get an API key](https://console.engine.galantis.com/sign-up)

The [Activepieces](https://www.activepieces.com) piece of [Galantis Engine](https://www.galantis.com/engine), one API for email and WhatsApp. You send from your own domain or your own number, and start a flow when a message is delivered, bounces or is answered.

## Install it

In Activepieces, open **Platform Admin**, **Pieces**, **Install Piece**, leave **Package Type** on **NPM Registry** and fill in:

- Piece name: `@galantis/piece-galantis-engine`
- Piece version: `1.0.0`

You need Activepieces 0.88.2 or higher.

## What is in it

| Trigger | Starts when |
| --- | --- |
| New Answer or Message | a person writes to you, by email or on WhatsApp |
| Message Delivered | an email or a WhatsApp message was delivered |
| Email Bounced | an email came back |

| Action | What it does |
| --- | --- |
| Send Email | sends an email to one person, with files, labels and a time of your choice |
| Reply to Email | answers an email that came in, in the same conversation |
| Send WhatsApp Template | sends an approved template; its details become fields of the form |
| Send WhatsApp Text | answers in your own words, for 24 hours after the person wrote to you |
| Find Message | finds a message you sent, with its status now |
| Find Received Message | finds the newest message of a person |
| Custom API Call | calls any address of the API with the key of your connection, and no other server |

## Connect

Take a key with full access from [API keys](https://console.engine.galantis.com/api-keys), made by an Owner or an Admin. A sandbox key reaches nobody, so you can try a flow with it.

## How it behaves

- **A retry sends nothing twice.** Each send has a key, made of the flow, the step, the run and the words. When the same step runs again in the same run, the API answers what it answered before. That holds for 24 hours. Two equal messages to one person in one run, as in a loop, go once. **Retry on Failure** and, in **Runs**, **Retry**, **From failed step** keep the run. **On latest version**, **Test Step** and a new event are another run, and send again.
- **Reference** makes it stricter. With an order number in it, this person gets one message per reference from this step within 24 hours, also from another run. Other words under the same reference are not sent, and the step says so.
- **An agent that calls a step without a flow** has no run of its own. There, the same words to the same person go once in 24 hours, unless it gives another reference.
- **A refusal is said.** Galantis Engine can take a message and still refuse it, for example because the address bounced before. The step then fails with the reason and what to do. Turn on **Go On When Refused** to handle it in the flow.
- **It waits when the API asks for it**, up to 3 times and at most 30 seconds each time, and sends under the same key.
- **Send At** takes a time such as `2027-03-01T09:00:00+01:00`. Without the `+01:00` it is in UTC. What is no such time sends nothing.
- **Errors say what to do**, with the field, in the words of the API. A key that does not work, a missing right, a full plan and a used reference are said in the words of the screen.
- **Triggers check the signature.** Each flow has a webhook endpoint of its own, made when you turn the flow on and deleted when you turn it off. A project has 1 endpoint on Free, 5 on Pro, 10 on Scale and 25 on Volume, sandbox and production together, so that is how many flows can start on an event. A call that is not signed by us, or was signed more than a day ago, starts nothing. When Activepieces hands on no raw body, the piece reads the event back from the API and does not believe the call.
- **Test Trigger shows your last events.** Before the first one it gives an example with the same fields, and says that it is one.
- **An out of office reply starts nothing and gets no answer**, unless you ask for it.
- **The key goes only to our API**, and only when its certificate is valid.

## The number a WhatsApp message leaves from

**Sending Number** lists each WhatsApp number of your project that can send, with the default one marked. Leave it empty for the default number, or give the ID of a number from an earlier step. The list needs a key with the right `connections:read`, and a key with full access has it.

## What is in the package

One file with all the code it needs, as Activepieces builds its own pieces. It asks npm for no other package. `THIRD-PARTY-LICENSES.txt` beside it holds the licences of the code that went in, and `bundled-packages.json` in the repository names each package with its version.

## Work on it

Node 22 or higher, and `openssl` for one test.

```bash
npm ci --ignore-scripts
npm test              # every action and trigger, against a stand-in for the API
npm run spoil         # breaks one rule at a time, and holds that a test turns red
npm run live          # the same steps against a test environment, its address in GALANTIS_TEST_API and a sandbox key in GALANTIS_TEST_KEY
npm pack --dry-run    # what goes into the package
```

`test/contract.json` is a cut of the API contract. The stand-in holds each request and each answer against it.

## Documentation and help

- [Galantis Engine for Activepieces](https://www.galantis.com/engine/activepieces): how it works, with examples
- [Documentation](https://www.galantis.com/engine/docs) and [every error with its fix](https://www.galantis.com/engine/messaging/errors)
- For AI assistants and coding agents: [llms.txt](https://www.galantis.com/engine/llms.txt). Every page of the documentation is also there as Markdown: add `.md` to its address
- Questions: support@galantis.com, or [an issue on GitHub](https://github.com/GalantisHQ/galantis-engine-activepieces/issues)

## License

[MIT](LICENSE). Galantis is a trade name of DigiFist BV, Antwerp, Belgium. Activepieces is a trademark of its owner. This piece is made by Galantis, not by Activepieces.
