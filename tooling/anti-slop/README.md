# Anti-slop scanner

`detect.mjs` is copied unchanged from [funboy322/avoid-ai-design](https://github.com/funboy322/avoid-ai-design) (`scripts/detect.mjs`) at commit `60f5853a706873da3a30b3ddf3cc29f9683c885c`, under the MIT licence in [LICENSE](LICENSE). It needs only Node.

Run from the repository root:

```sh
node tooling/anti-slop/detect.mjs docs/styleguide.html
```

Exit code 2 means a P0 or P1 finding. The gate (spec section 6.1) is 0 P0, 0 P1 and fewer than 6 distinct findings per file. It reads source only, so screenshots still have to be reviewed.

To update, copy the file from a newer commit, read the diff first and change the commit above.

## Edit-time hook

`hook.mjs` is run by the Claude Code `PostToolUse` hook in `.claude/settings.json`. After an edit to an `.html`, `.css`, `.tsx` or `.jsx` file under `apps/`, or to `docs/styleguide.html`, it runs the scanner and shows any P0 or P1 findings. Other files are ignored.
