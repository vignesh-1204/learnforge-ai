# Contributing to LearnForge AI

## Test a lesson

Try the [sample lesson](https://learnforge-ai-chi.vercel.app/demo.html) on a phone or desktop. Choose a wrong answer first, find the relevant row in the table, then correct your choice. Check that you can reset the quiz and open the flashcard. Keyboard users can tab to the answer group and use the arrow keys.

[Report feedback](https://github.com/vignesh-1204/learnforge-ai/issues/new?template=feedback.yml) with your browser, what you tried and the first thing that confused you. Reports are public. Remove names, student IDs, API keys, private notes and personal details from screenshots.

For a sensitive security problem, use GitHub's private vulnerability reporting option if enabled. Avoid posting details in a public issue.

## Send a change

1. Check [existing issues](https://github.com/vignesh-1204/learnforge-ai/issues) for a similar report. For a larger change, describe the problem and proposed approach first.
2. Fork the project, create a branch and follow the [local setup](README.md#run-the-full-workspace-locally).
3. Make one focused change. For a bug fix, include a test that fails on the original behaviour. Use original sample data that can be shared publicly.
4. Run the [development checks](README.md#development). For interface changes, try both desktop and mobile layouts and include a screenshot with sample data.
5. Link the issue in your pull request, describe the user-visible result and list which checks passed, failed or were skipped.

## Reviewing feedback

Reproduce the report with sample data. Record the affected browser and the steps that worked. Link fixes to the original issue and ask the reporter to confirm the outcome when possible.

For impact reports, record the period measured, the source of each count and what was counted. Separate unique users, visits, downloads and public feedback. Exclude test sessions, automated visits and duplicate reports. Leave unknown figures blank. Publish aggregate data only.
