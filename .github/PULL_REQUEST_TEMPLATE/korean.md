# Pull Request

<!-- PR은 `develop` 브랜치를 대상으로 합니다. CONTRIBUTING.md를 참고해주세요. -->

## 1. 작업 요약

이번 PR에서 수행한 작업을 간단히 설명해주세요.

## 2. 관련 이슈

<!-- 관련 이슈가 없다면 "없음"으로 작성해주세요. -->
- Closes #이슈번호

## 3. 변경 사항

### Extension (`src/`)

-

### Webview (`webview-ui/`)

-

### Orca 플러그인 (`orca/`)

-

### 기타 (빌드, 설정, 문서 등)

-

## 4. 변경 유형

해당하는 항목에 체크해주세요.

- [ ] 새 기능 추가
- [ ] 버그 수정
- [ ] 리팩토링 (기능 변경 없음)
- [ ] 스타일/UI 변경
- [ ] i18n (다국어) 추가/수정
- [ ] 빌드/설정 변경
- [ ] 문서 수정
- [ ] 테스트 추가/수정

## 5. 테스트

변경 사항을 어떻게 검증했는지 작성해주세요.

- [ ] `npm test` 통과
- [ ] `npm run lint`, `npm run typecheck` 통과
- [ ] VS Code에서 Extension Host로 직접 실행 확인
- [ ] `npm run typecheck:orca` 통과, Orca에서 직접 실행 확인 (Orca 플러그인에 영향이 있는 경우)
- [ ] 다크/라이트 테마 모두 확인 (UI 변경 시)

## 6. 스크린샷 (선택)

UI 변경이 있는 경우 Before/After 스크린샷을 첨부해주세요.

## 7. 체크리스트

- [ ] 새 메시지 타입 추가 시 `message-bus.ts`에 정의 완료
- [ ] UI 문자열 추가 시 `en.ts`, `ko.ts`, `zh.ts` 모두 업데이트
- [ ] Extension 측 문자열 추가 시 `l10n/bundle.l10n.json`, `bundle.l10n.ko.json`, `bundle.l10n.zh-cn.json` 모두 업데이트
- [ ] 불필요한 `console.log` 또는 디버그 코드 제거

## 8. 참고 사항 (선택)

리뷰어가 알면 좋은 맥락이나 주의사항이 있다면 작성해주세요.
