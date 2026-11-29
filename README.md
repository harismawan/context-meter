# context-meter

A Claude Code mod that shows how much of the context window the current session uses.

- **Meter under the prompt** (terminal): a fill bar with percent and `used/window` tokens in the status line row, above any status line you already have. Colored green / yellow (70%+) / red (90%+). Updates after every API response, so it moves while a turn is still running, and grows with an estimate (marked `~`) while a response streams.
- **Band above the prompt** (desktop app, VS Code): the same meter with Details and Hide buttons, since the status line is terminal-only.
- **`/ctx`**: toggles a pane with the per-category breakdown (as `/context` shows it), plus the auto-compact threshold. Close it with the Close button, Esc, or `/ctx` again.
- **Toast** once when the context passes 80%.

The breakdown is a local estimate; the band's figure is the last API response's input tokens, plus about one token per 4 streamed characters while a response is arriving.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install context-meter --marketplace harismawan/context-meter
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install context-meter --marketplace harismawan/context-meter
```

## Develop

```
claude --plugin-dir ./context-meter
claude plugin validate .
claude plugin test .
```

## License

MIT, see [LICENSE](LICENSE).
