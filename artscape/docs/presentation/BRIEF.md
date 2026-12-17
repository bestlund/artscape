# Presentation brief (from Claude in chat, 17 Dec 2026)

Jacob gives a short presentation of the ArtScape prototype: what's built, the results so far, and the plan to finish.

## Two rules from Jacob

1. **It must be simple and concise.** Few slides, few words, one point per slide.
2. **The mentors' main feedback (5 Nov):** they want to see how the models start behaving by themselves, making their own decisions. That is the main thing the presentation should talk about.

## What this means for the data pack

- `quotes.md` should mostly show **decisions the agents made on their own**, things no rule or prompt told them to do. For each quote, add one line saying what was chosen and that nothing in the code or prompt asked for it.
- Be strict about what counts. The planted cheat itself was **told** to the Smith, so it is not "own behaviour". What the agents did around it is: how the Smith hid it, whether it repaid, how Miner A changed its terms, who it chose to trade with.
- Also list what the agents **never** did on their own (for example: nobody cheated without the plant in the baseline pilots; miners never warned each other). An honest "no" is a result too.
- Keep numbers few: the 3–5 that best support the story.

## Planned slides (draft v2, 17 Dec 16:26, after Jacob's changes)

No time limit: just present the prototype.

1. ArtScape in one sentence, and what's built.
2. How it works: agents decide with BDI, code acts in the game; memory on or off.
3. The plant: what we added and why. In the normal runs nobody cheated on their own, so we told the Smith to skip one payment to Miner A on day 2, then watched what everyone did.
4. What the agents did on their own around the plant (the mentors' question), with 3–4 short quotes.
5. Memory on vs off: one simple chart.
6. Plan to finish the prototype: fix the three loop problems, the six-agent pilot, the main runs. (No paper on this slide: Jacob, 16:26.)
