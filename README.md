# Support Answer Cache

A cache for an AI support assistant that cuts the bill and never hands one customer another customer's data.

Customers ask the same things all day in different words, and a company pays a model for every answer. The
obvious fix is to save each answer under its question. Then two people ask "where is my card?", and the second
one is told where the first one's card is.

**[Open the dashboard](https://karthik1210100.github.io/support-answer-cache/)**: see what 1,000 real questions
saved, move the dial that decides when two questions are "the same", and read the wrong answers each setting
would have sent.

![The dashboard: where the answers came from, and the dial](docs/demo.png)

## How it works

The cache never asks what a question *looks* like. It asks **what the answer was made from**.

The model starts with only the question, the customer's plan and the public policy book. If it needs the
customer's records, it has to ask, and the code fetches them. So the code knows which answers hold private
data. Those are saved for that customer alone, and deleted when their records change. Only answers made from
public text are shared, and only if they repeat nothing personal that the customer typed.

Three layers save money:

1. **Same question.** Same words, same plan: the saved answer, in about a millisecond.
2. **Similar question.** A small model on the same machine measures how alike two questions are. Above a set level,
   and with the same numbers in both, the saved answer is used.
3. **Prefix caching.** The long policy book comes first in every request, so the model provider charges a
   tenth for it.

The key holds the model, its settings, the tools, the whole prompt and the customer's plan. Change one word of
the prompt and the cache is empty. A new policy, a rebuilt catalogue or a changed customer record also
empties what it should.

## Results

1,000 real bank customers' questions ([BANKING77](https://github.com/PolyAI-LDN/task-specific-datasets)) were
answered once by Claude Haiku and then replayed through the real cache and a real Redis. The customers, their
records and the bank are invented.

<!-- results -->
<!-- /results -->

**Read these numbers with care.**

- Only the questions are real. The mix is mine: six topics picked by a random draw carry most of the log, and
  one question in five is a repeat.
- The log is about two hours of traffic, starting from an empty cache. A cache that has run all day would
  reuse more. I did not measure how much.
- There are few similar-question answers to check, so "under 1%" is what was seen, not what is proven. The
  "could be up to" column is the honest reading.
- The judge is an AI from the same family as the assistant, and they may share blind spots. No person has
  checked its verdicts.
- The bill is the list price of Claude Haiku. It includes about 600 tokens a call that the Claude CLI adds. It
  leaves out the server that runs Redis.
- Haiku is cheap, so the dollars are small. The percentages matter more, and they matter on a dearer model.

## What still goes wrong

TODO

## What I learned building it

TODO

## Run it

Needs [Bun](https://bun.sh) 1.4 and Redis 8 (`redis-server` on the path). The tests and the replay start a
Redis of their own on a free port and need no model.

```bash
bun install
bun test             # includes Redis down, races, and each event that empties the cache
bun run evals        # replays the recorded questions at 20 settings, and fails on a leak or a changed result
bun run report       # fails if this page does not match the results
bun run demo         # builds the dashboard into dist/
bun run start        # the real thing on port 8080; needs Redis at REDIS_URL and the Claude CLI, and uses quota
```

To record again with the real model: `bun evals/record.ts --set log`, then `bun evals/run-judge.ts --set log`.

## How the code is arranged

| Folder | Job |
|---|---|
| `src/bank` | The invented bank: policy book, plans, customers |
| `src/assistant` | Asks the model, fetches records when it asks for them, and notes that it did |
| `src/cache` | What may be shared (`shareable.ts`), the layers (`answer-cache.ts`) and everything that touches Redis (`store.ts`) |
| `src/server.ts` | The service and the live dashboard |
| `evals` | The questions, the recorded answers, the replay, the judge and the scripts behind every number here |

Design principles, where they paid off:

- **Single responsibility:** "may this be shared?" is one function of a few lines with no Redis and no model in
  it. It is the part that must never be wrong, so it is the part that is easiest to read and test.
- **Dependency inversion:** the cache is handed "something that computes an answer". The server gives it
  Claude and the replay gives it a recording, so the numbers above come from the code that runs live.
- **One place for failure:** every step of the cache runs through one function that turns any error into a
  miss. Redis can be down, slow or wrong, and the customer still gets an answer.

The [design document](docs/DESIGN.md) has the holes I looked for, the options turned down and the known gaps.

## Sources and licences

Questions: [BANKING77](https://github.com/PolyAI-LDN/task-specific-datasets) by PolyAI
([paper](https://arxiv.org/abs/2003.04807), CC BY 4.0). Similarity model:
[bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) (MIT). Share of repeated questions:
[Markatos, "On caching search engine query results"](https://doi.org/10.1016/S0140-3664(00)00308-X).

Project brief from baswe.ai. Built with AI coding tools. MIT licence.
