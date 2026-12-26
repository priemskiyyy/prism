# Do the skills help?

`run.mjs` gives an agent that has never seen this repository a small app and one ticket, with the skills of the package or without them. Tests that the agent does not see grade the work. `pnpm test:evals` proves that the ticket can be solved and that the app does not solve it by itself. The runs with agents are made by hand.

`toggle-house` asks for an adapter over an SDK that logs a failed switch and keeps the flags of the user before. The ticket says that several people share one tablet, and not what follows from it. Prism's own adapters had this mistake four times.

## What came out

One round with a small model, two runs with the skills and two without. Four runs show a tendency at most, never a rate.

| Ticket         | With the skills | Without them  |
| -------------- | --------------- | ------------- |
| `toggle-house` | 7 of 7, twice   | 5 of 7, twice |

- Both runs with the skills look at whose toggles were loaded, and fail the switch. A comment in each repeats what `write-adapter` says about it.
- Both runs without them noticed too that the toggles can belong to somebody else, and answer none of them then. So nobody saw the flags of another nurse. But the switch counts as a success: the status is `ready`, and no later read asks Toggle House again, also when the network is back.
- One of the two failed tests asks for the status `error`, which the ticket does not mention. Without that assertion they pass 6 of 7. The other one, that the next read asks again, is what a nurse would run into.
- The agents were started from a session inside this repository, and its `AGENTS.md` may have been in front of them. These runs are not as clean as an agent on another machine.
