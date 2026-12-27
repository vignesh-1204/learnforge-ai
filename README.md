# LearnForge AI

Turn a lecture or a set of notes into questions you can practise. Check a cited answer against its source, then turn difficult ideas into flashcards for spaced review.

**[Try the half-adder lesson](https://learnforge-ai-chi.vercel.app/demo.html)** · [Open the workspace](https://learnforge-ai-chi.vercel.app/) · [Share feedback](https://github.com/vignesh-1204/learnforge-ai/issues/new?template=feedback.yml) · [Contribute](CONTRIBUTING.md)

[![A half-adder source note, truth table, flashcard and quiz with an explained answer](docs/images/lesson.jpg)](https://learnforge-ai-chi.vercel.app/demo.html)

## Try it in a minute

1. Open the [sample lesson](https://learnforge-ai-chi.vercel.app/demo.html) in a recent browser. You can also open [public/demo.html](public/demo.html) directly from a downloaded copy.
2. Predict the sum and carry for two inputs of 1. Choose an answer and compare the explanation with the truth table.
3. Open the flashcard and explain the difference between a half adder and a full adder.

The sample is a fixed, interactive example. It needs no account, database or AI key. Answers stay on the page. The separate hosted workspace is a preview and may lose data between sessions. Use sample material there and keep private notes and API keys off the public preview.

## Run the full workspace locally

Use **Node.js 22**, npm and Git. From a terminal, run these commands.

```sh
git clone https://github.com/vignesh-1204/learnforge-ai.git
cd learnforge-ai
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Leave the terminal running while you study. With no database URL, local data lives in `.data/pglite/`. Without AI keys, supported tools use demo responses. A citation points to source material, but you still need to check the answer.

**First study set** — Create a local account, select **New Study Set** and name it *Logic gates*. Open the set, select **Paste Text / Transcript**, paste the paragraph below and choose **Ingest Source**.

> A half adder has two inputs, A and B. Its sum is A XOR B. Its carry is A AND B. When both inputs are 1, the sum bit is 0 and the carry bit is 1.

Try asking which gate produces the carry. Compare the answer with the second and third sentences. When using a live model, a configured provider may receive course material. Use only material you can share.

<details>
<summary>See the workspace homepage</summary>

![LearnForge AI homepage showing a sample source citation](docs/images/workspace.jpg)

</details>

## What you can do

| Task | Where to start |
| --- | --- |
| Import slides, text, PDFs or lecture transcripts | Dashboard → New Study Set |
| Check a note or tutor answer | Open a citation in the source viewer |
| Practise for an exam | Quizzes, flashcards and the review planner |
| Explain a concept aloud | Roleplay or Lecture Studio |
| Take revision material elsewhere | Export notes or an Anki deck |

## Development

The app uses Next.js, React, TypeScript, Drizzle and PostgreSQL. See the [architecture](docs/ARCHITECTURE.md), [database schema](docs/SCHEMA_SPEC.md), [deployment guide](docs/DEPLOYMENT.md) and [known limitations](docs/KNOWN_LIMITATIONS.md). For optional integrations, copy [the environment template](.env.example) to `.env.local` and set only what you need. Never commit credentials.

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Stop the development server before browser tests. Playwright starts the production build on port 3000. To use your own Chrome installation, set `CHROME_PATH` to the executable. To run just the sample lesson checks, use `npm run test:e2e -- sample-lesson` after building.

## Help improve the project

Did an explanation help you find a mistake? Did a button fail on your phone? [Tell us what happened](https://github.com/vignesh-1204/learnforge-ai/issues/new?template=feedback.yml). Public reports should contain sample data only. See the [contributor guide](CONTRIBUTING.md) and [change log](CHANGELOG.md).
