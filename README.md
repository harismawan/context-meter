# context-meter

A Claude Code mod that shows how much of the context window the current session uses.

- **Band above the prompt**: a fill bar with percent and `used/window` tokens, colored green / yellow (70%+) / red (90%+). Updates after every turn.
- **`/ctx`**: toggles a pane with the per-category breakdown (as `/context` shows it), plus the auto-compact threshold. Close it with the Close button, Esc, or `/ctx` again.
- **Toast** once when the context passes 80%.

The breakdown is a local estimate; the band's figure is the last API response's input tokens.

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
