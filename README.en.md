<p align="center">
  <img src="docs/images/masthead.png" width="100%" alt="Calculus Studio">
</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="examples/chapter-04/README.md">Chapter 4</a> ·
  <a href="docs/guide.md">Setup guide in Chinese</a>
</p>

**Calculus Studio** pairs a worked lesson with a problem set. Try a problem on paper, reveal a single hint if you get stuck, then compare the key steps. Flag difficult problems for review at intervals of 1, 3 and 7 days.

![A lesson on antiderivatives beside a practice problem with one hint revealed](docs/images/workbench.png)

## Read the chapter

The interface and lessons are in Simplified Chinese. The included [chapter on indefinite integrals](examples/chapter-04/README.md) covers antiderivatives, substitution, integration by parts and rational functions. It includes four lessons, a mixed review, 43 exercises and seven illustrated explanations. The [mixed practice sheet](examples/chapter-04/review/practice.md) contains no solutions.

## Run locally

Install Node.js 24. Download the ZIP from the **Code** menu, extract it and run these commands in the directory containing `package.json`.

```sh
npm ci
npm run demo
```

Open [127.0.0.1:4178](http://127.0.0.1:4178). Use `npm start` on subsequent runs. For development, `npm run check` runs type checking, tests and the production build.

The app initializes a working copy of the chapter under `.local/course/`. Reading, practice, hints and review work without a model provider. Optional online tutoring may transmit selected material, chat messages and uploaded images to the provider you configure. Keep local data, credentials and backups out of version control.

## Permissions

The project code and original study material are public for viewing. No additional license is granted for them at this time. Third-party materials and bundled fonts remain subject to their respective terms.
