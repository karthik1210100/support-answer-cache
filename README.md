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
2. **Similar question.** A small model on the same machine measures how alike two questions are. Above 93%,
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
