# Pull Request

<!-- Pull requests target the `develop` branch. See CONTRIBUTING.md. -->

## 1. Summary

Provide a brief description of the changes introduced in this PR.

## 2. Related Issue

<!-- If there is no related issue, write "N/A". -->
- Closes #issue_number

## 3. Changes

### Extension (`src/`)

-

### Webview (`webview-ui/`)

-

### Orca plugin (`orca/`)

-

### Other (build, config, docs, etc.)

-

## 4. Type of Change

Check all that apply.

- [ ] New feature
- [ ] Bug fix
- [ ] Refactoring (no functional changes)
- [ ] Style / UI update
- [ ] i18n (localization) addition or update
- [ ] Build / configuration change
- [ ] Documentation update
- [ ] Test addition or update

## 5. Testing

Describe how you verified the changes.

- [ ] `npm test` passed
- [ ] `npm run lint` and `npm run typecheck` passed
- [ ] Manually tested via VS Code Extension Host
- [ ] `npm run typecheck:orca` passed, and manually tested in Orca (if the change affects the Orca plugin)
- [ ] Verified in both dark and light themes (if UI was changed)

## 6. Screenshots (optional)

If this PR includes UI changes, please attach before/after screenshots.

## 7. Checklist

- [ ] New message types are defined in `message-bus.ts` (if applicable)
- [ ] UI strings are added to `en.ts`, `ko.ts` and `zh.ts` (if applicable)
- [ ] Extension-side strings are added to `l10n/bundle.l10n.json`, `bundle.l10n.ko.json` and `bundle.l10n.zh-cn.json` (if applicable)
- [ ] No leftover `console.log` or debug code

## 8. Additional Context (optional)

Add any other context or notes that reviewers should be aware of.
