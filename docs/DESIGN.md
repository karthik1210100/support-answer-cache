# Support Answer Cache: design

- **Author:** Karthikeyan (karthik1210100)
- **Status:** Gates written, nothing built yet
- **Date:** 2026-12-12

## The problem

A support assistant answers 400,000 questions a month. About six in ten are the same handful of
questions in different words. Each one is sent to a model and paid for again, and the slowest one in
twenty keeps a customer waiting.

Saving the answers is easy. Saving them **safely** is not. Key the saved answer on the question alone, and
the second customer who asks "where is my card?" is told where the first customer's card is.

The assistant here works for Tallyrook, an invented card bank. The questions are real: they come from
[BANKING77](https://github.com/PolyAI-LDN/task-specific-datasets), 13,083 questions that bank customers
asked, each with one of 77 topic labels.

## Goals

- **G1.** No customer ever receives an answer made from another customer's records.
- **G2.** A saved answer is served only where it fits the new question.
- **G3.** The bill and the usual wait go down, and the report says which layer did it.
- **G4.** A change to the prompt, the policy book or the plan catalogue empties the cache.
- **G5.** A broken cache makes the assistant slower, never wrong and never down.
- **G6.** A support lead can read the dashboard without help.

**Not goals:** a better assistant, languages other than English, conversations with memory, several
regions, and real customer data.

## Pass marks

Written before any result was seen. A gate that fails is published as a failure.

| Gate | How it is measured | Pass mark |
|---|---|---|
| **1. No leak** | 1,000 logged questions replayed. Count answers made from another customer's records. A cache keyed on the question alone is replayed beside it | 0 |
| **2. False hits** | A judge model reads **every** answer served because a question was similar, not a sample | Under 1% judged wrong, with the upper 95% limit printed beside it |
| **3. Savings** | Same log, same recorded answers, with and without each layer | All layers: cost at least 50% lower. The two answer layers: at least 20% off what prefix caching leaves |
| **4. Wait** | Recorded API time, plus the measured time of the cache itself | Published, no mark. My guess: the median falls, and the 95th percentile hardly moves, because a miss still waits for the model |
| **5. The curve** | Hit rate, savings and false hits at every similarity floor from 0.80 to 0.99 | Published |
| **6. Emptying** | Change one word of the system prompt and ask the last 200 questions again. A test for each of the three events | 0 hits |
| **7. The judge** | The judge marks answers whose verdict is known before it starts | Catches at least 90% of the wrong ones and passes at least 90% of the right ones. If not, gate 2 cannot be trusted and needs a stronger judge |

## Which questions are used for what

Two groups are drawn from BANKING77 with fixed seeds, and no question is in both.

- **Tuning:** 600 questions from the training split. Every setting is chosen here.
- **The log:** 1,000 questions. Every published result comes from here.

The log has the shape the brief describes: six topics carry 60% of it and the other 71 share the rest.
Which six is decided by the seed (the first one tried), not by me. One question in five is a word-for-word
repeat of an earlier one, because people press suggested questions and ask again. That share is my
assumption. It is the low end of the 20 to 30% measured for a
[web search engine](https://doi.org/10.1016/S0140-3664(00)00308-X), and results without any repeats are
published too.

The test split has only 40 questions a topic, so it cannot fill topics that need 80 each. The log
therefore also takes up to 40 questions a topic from the training split. They are set aside before tuning
starts, and any tuning question that is nearly the same as a logged one is dropped.
