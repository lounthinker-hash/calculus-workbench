<p align="center">
  <img src="docs/images/masthead.png" width="100%" alt="Calculus Studio">
</p>

<p align="center">
  <a href="https://lounthinker-hash.github.io/calculus-workbench/"><strong>Live Chapter 4 Demo</strong></a> ·
  <a href="README.md">简体中文</a> ·
  <a href="examples/chapter-04/README.md">Chapter 4</a> ·
  <a href="examples/chapter-04/review/practice.md">Mixed Practice</a> ·
  <a href="docs/guide.md">Setup guide (中文)</a>
</p>

> **Work through calculus on paper without getting spoiled by the full solution.** Calculus Studio places a worked lesson beside the problem set: reveal just the first hint when stuck, compare key steps afterward, and revisit missed problems at 1, 3, and 7-day intervals.

`Browser demo ready` · `Works offline without AI` · `MIT code / CC BY-NC-SA 4.0 notes`

![A lesson on antiderivatives beside a practice problem with one hint revealed](docs/images/workbench.png)

---

## Included Chapter 4: Indefinite Integrals

Try the **[live browser demo](https://lounthinker-hash.github.io/calculus-workbench/)** (progress saved locally in your browser), or read the Markdown sources directly below. The interface and lessons are in Simplified Chinese, covering antiderivatives, substitution, integration by parts, and rational functions across four lessons, a mixed review, 43 exercises, and seven illustrated explanations. The [mixed practice sheet](examples/chapter-04/review/practice.md) omits solutions so you can test yourself first.

| Lesson | Exercises | Check before solving |
| --- | --- | --- |
| [4.1 Antiderivatives & properties](examples/chapter-04/4.1/lesson.md) | [7](examples/chapter-04/4.1/practice.md) | Does a point on the left branch fix the integration constant on the right? |
| [4.2 Integration by substitution](examples/chapter-04/4.2/lesson.md) | [12](examples/chapter-04/4.2/practice.md) | What sets the sign when removing a radical via substitution? |
| [4.3 Integration by parts](examples/chapter-04/4.3/lesson.md) | [8](examples/chapter-04/4.3/practice.md) | Which factor makes the remaining integral simpler when differentiated? |
| [4.4 Rational functions](examples/chapter-04/4.4/lesson.md) | [8](examples/chapter-04/4.4/practice.md) | Why start an improper rational fraction with polynomial division? |
| [Chapter review](examples/chapter-04/review/lesson.md) | [8](examples/chapter-04/review/practice.md) | When the method is not named, what goes on your first line? |

<details>
<summary><strong>Preview: substitution knowledge map & self-check checklist</strong></summary>

![Substitution knowledge map covering differential factors, radical signs, and back-substitution checks](docs/images/map.png)

</details>

<details>
<summary><strong>Preview: dark reading mode & integration-by-parts area diagram</strong></summary>

![Dark mode showing the integration-by-parts area diagram and exercise hints](docs/images/night.png)

</details>

---

## Run locally (no AI key required)

Install **Node.js 24**, download and extract the ZIP from **Code → Download ZIP** (or clone the repo), and run the following inside the folder containing `package.json`:

```sh
npm ci
npm run demo
```

Open [`127.0.0.1:4178`](http://127.0.0.1:4178). The first launch initializes a working copy of Chapter 4 under `.local/course/`. Use `npm start` on later runs.

Reading lessons, step-by-step hints, knowledge maps, and 1/3/7-day spaced repetition all work without configuring any model provider.

---

## Data & stack

- **Local data vs. optional AI:** Progress and notes stay local by default. Optional online tutoring may send the selected problem, lesson excerpt, chat messages, and uploaded scratchpad images to the model provider you configure. See [the setup guide](docs/guide.md) for backup paths, provider config, and data scope.
- **Tech stack:** React, TypeScript, Vite, Express, and KaTeX. Run `npm run check` for type-checking, tests, and production build; `npm run build:pages` builds the static browser demo.

---

## License

- **Source code and UI components** are licensed under the [MIT License](LICENSE).
- **Original study notes, curated problem sets, and diagrams** are shared under [CC BY-NC-SA 4.0](CONTENT-LICENSE.md) (non-commercial, attribution, share-alike).
- Textbook citations refer to their respective sources; third-party packages and [bundled fonts](public/fonts/) remain under their own licenses.
