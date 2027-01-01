# Git Graph+

[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code-007ACC?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB3aWR0aD0iMTYiIGhlaWdodD0iMTYiIHZpZXdCb3g9IjAgMCAxNiAxNiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiBmaWxsPSJ3aGl0ZSI+PHBhdGggZD0iTTE1LjQzNCAxLjcyODg3TDEyLjE0IDAuMTQ0ODc1QzEyLjAwMiAwLjA3ODg3NSAxMS44NTUgMC4wNDY4NzUgMTEuNzA5IDAuMDQ2ODc1QzExLjM1MyAwLjA0Njg3NSAxMS4xOCAwLjIxMTg3NSAxMS4xNTUgMC4yMjg4NzVDMTEuMDczIDAuMjcwODc1IDExLjAwNSAwLjMzNzg3NSAxMS4wMDQgMC4zMzg4NzVMNC42OTggNi4wODg4OEwxLjk1MSA0LjAwNDg4QzEuODMyIDMuOTEzODggMS42OSAzLjg2OTg3IDEuNTQ4IDMuODY5ODdDMS4zODcgMy44Njk4NyAxLjIyNiAzLjkyNzg4IDEuMSA0LjA0Mjg4TDAuMjE5IDQuODQzODdDMC4wNzQgNC45NzU4NyAwLjAwMSA1LjE1Njg4IDAuMDAxIDUuMzM2ODdDMC4wMDEgNS41MTY4NyAwLjA3MyA1LjY5Njg4IDAuMjE4IDUuODI4ODhMMi42IDguMDAwODhMMC4yMTcgMTAuMTcxOUMwLjA3MiAxMC4zMDM5IDAgMTAuNDgzOSAwIDEwLjY2MzlDMCAxMC44NDM5IDAuMDczIDExLjAyNDkgMC4yMTggMTEuMTU2OUwxLjA5OSAxMS45NTc5QzEuMjI2IDEyLjA3MjkgMS4zODYgMTIuMTMwOSAxLjU0NyAxMi4xMzA5QzEuNjg4IDEyLjEzMDkgMS44MyAxMi4wODU5IDEuOTUgMTEuOTk1OUw0LjY5NyA5LjkxMTg3TDExLjAwMyAxNS42NjE5QzExLjAwMyAxNS42NjE5IDExLjA3MiAxNS43Mjk5IDExLjE1NSAxNS43NzE5QzExLjE3OSAxNS43ODg5IDExLjM1MyAxNS45NTI5IDExLjcwOSAxNS45NTI5QzExLjg1NSAxNS45NTI5IDEyLjAwMyAxNS45MjA5IDEyLjE0MSAxNS44NTQ5TDE1LjQzNSAxNC4yNzA5QzE1Ljc4MSAxNC4xMDQ5IDE2LjAwMSAxMy43NTM5IDE2LjAwMSAxMy4zNjk5VjIuNjI4ODhDMTYuMDAxIDIuMjQ0ODcgMTUuNzgxIDEuODk0ODggMTUuNDM1IDEuNzI3ODdMMTUuNDM0IDEuNzI4ODdaTTcuMjE3IDcuOTk5ODhMMTIuMDAyIDQuMzY5ODdWMTEuNjI5OUw3LjIxNyA3Ljk5OTg4WiIvPjwvc3ZnPg==)](https://marketplace.visualstudio.com/items?itemName=the0807.git-graph-plus)
[![Open VSX](https://img.shields.io/badge/Open%20VSX-a60ee5?style=for-the-badge&logo=openvsx&logoColor=white)](https://open-vsx.org/extension/the0807/git-graph-plus)
[![Orca Plugins](https://img.shields.io/badge/Orca-262626?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB3aWR0aD0iMzE4LjYwMjMzIiBoZWlnaHQ9IjIwMi42NjY2NyIgdmlld0JveD0iMCAwIDMxOC42MDIzMiAyMDIuNjY2NjciIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI%2BPGcgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoLTYuNjY2NjY2OSwtNzAuNjY2NjY5KSI%2BPHBhdGggc3R5bGU9ImZpbGw6I2ZmZmZmZiIgZD0ibSAxNzcuODEzMTEsMjQ4LjMzMzM0IGMgMjMuODIzMDQsLTQxLjI5NzkzIDQwLjU0MDQ1LC02Ni44NDYyNiA0OS41MTIwNywtNzUuNjY2NjcgNi44MTY4NSwtNi43MDE5NiAxMC4wNzM3MywtOC43Mzc0IDIwLjA3MjY1LC0xMi41NDQ3NSAzNC41NzgyMiwtMTMuMTY2NTUgNjEuMDQ2NzQsLTI2Ljc4NzMzIDcyLjM3MjIyLC0zNy4yNDI5NSA5LjYyOTI0LC04Ljg4OTY2IDkuMzQyODYsLTkuMDExNDIgLTIzLjQzNjcxLC05Ljk2NCAtMzUuNzE3NTYsLTEuMDM3OTYgLTQzLjcyOTg5LDAuNDIxMTkgLTYyLjE3NTQ2LDExLjMyMyAtMTYuNzIxMTgsOS44ODI2NSAtMzQuMjAxMDMsMzAuMTEyMjUgLTQyLjc0NzA0LDQ5LjQ3MTU3IC0yLjU3MzUzLDUuODI5ODUgLTE0LjgxMjk0LDQ0LjMwNTYgLTI3Ljk2Mzk5LDg3LjkwNzQ3IC0yLjg2MDM2LDkuNDgzNDMgLTMuMDI0NjYsMTEuNzE2MzMgLTAuODYyMTMsMTEuNzE2MzMgMC40NDM4MiwwIDcuMjk2NTksLTExLjI1IDE1LjIyODM5LC0yNSB6IG0gLTY1LjE0NjQ0LC04LjMyMjY3IEMgMTIwLDIzOS4zMzI2IDEzMC41LDIzNy41MDk3OSAxMzYsMjM1Ljk1OTk4IGMgNS41LC0xLjU0OTggMTIuMjUsLTMuMTM3ODMgMTUsLTMuNTI4OTUgMi43NSwtMC4zOTExMSA1LC0wLjk1NDg1IDUsLTEuMjUyNzUgMCwtMC4yOTc4OSAyLjE1MTM1LC03LjU4NDg3IDQuNzgwNzgsLTE2LjE5MzI4IDguNDkyMDksLTI3LjgwMjAxIDEyLjIxMzM0LC00MC40MTYyOSAyMS4xMzc0NywtNzEuNjUxNjYgNC44MTg5MSwtMTYuODY2NjcgMTEuMjM1MDIsLTM5LjE4NSAxNC4yNTgwMiwtNDkuNTk2MzAxIDUuMTI4MDMsLTE3LjY2MTAzIDUuNzQ3NjMsLTIzLjA3MDM3IDIuNjQyNTMsLTIzLjA3MDM3IC0xLjg0ODg3LDAgLTQuMDcwNDgsNi45MDgyOTMgLTE2LjcyMjQzLDUyLjAwMDAwMSAtMjEuNzg5NzUsNzcuNjU4OTYgLTIwLjgwODA2LDc0Ljc0MzkzIC0yNi44NDc5NCw3OS43MjI1MSAtNy41OTI1LDYuMjU4MzggLTI1LjAzOTE2LDE0LjgyNTI0IC0zNi4xMDg1NiwxNy43MzA0NCAtMTcuMDk0Nyw0LjQ4NjU2IC0zMy40MTA1OTksMy44NjcyNCAtNTMuMTE2NzY1LC0yLjAxNjIyIC0xOC41NjkyNDIsLTUuNTQ0MDMgLTIzLjE0MjY2MiwtNS44MDI4NCAtMzMuNjM5NzU0LC0xLjkwMzcgLTUuODc1NDI0LDIuMTgyNDIgLTkuODY0MTUyLDUuMDQzNjMgLTE2LjcxNjY4NCwxMS45OTEyNyAtNC45NSw1LjAxODcgLTkuMDAwMDAwMSwxMC4wMjg4NCAtOS4wMDAwMDAxLDExLjEzMzY0IDAsMS43NTE3NCA1LjkyNzY5MjEsMi4wMDI5OSA0Ni4zMzMzMzUxLDEuOTYzODMgMjUuNDgzMzM0LC0wLjAyNDcgNTIuMzMzMzM4LC0wLjU5OTY5IDU5LjY2NjY2OCwtMS4yNzc3NyB6IE0gMjUyLjY5NTEzLDEwNC42MzcwOCBjIDEyLjE4MjY3LC0zLjQ4NjUxIDE1Ljc3MzA0LC03Ljg5NTUwMyA5LjYzODIxLC0xMS44MzU3NzMgLTEwLjE5Mjk2LC02LjU0NjcyNiAtMzYuMTk4NDksLTEuNzczMDEgLTQxLjE5NDM2LDcuNTYxODYzIC0xLjI1NTYsMi4zNDYxIC0wLjk4Njk4LDMuMjAzNyAxLjY4MzUzLDUuMzc1IDIuNjk0NzEsMi4xOTA5OCA0LjU5OTkxLDIuNDc2OTEgMTIuNTM5MjgsMS44ODE4OSA1LjE0ODk5LC0wLjM4NTkgMTIuOTQ4OTksLTEuNzI4MjQgMTcuMzMzMzQsLTIuOTgyOTggeiIgLz48L2c%2BPC9zdmc%2B)](https://orca.dev/plugins/the0807/git-graph-plus)

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-555?style=for-the-badge)](LICENSE)

[English](README.md)

VS Code와 [Orca](https://github.com/stablyai/orca)를 위한 모던 Git GUI. 커밋 히스토리를 시각화하고, 브랜치를 관리하고, 고급 Git 작업까지 에디터를 벗어나지 않고 수행할 수 있습니다.

> 스테이징, 커밋, 인라인 블레임은 VS Code나 Orca의 내장 소스 제어를 사용합니다. Git Graph+는 그 외 모든 것에 집중합니다.

![Git Graph+](resources/main.gif)

---

## 주요 특징

- **인터랙티브 커밋 그래프** - 색상 구분 브랜치 레일, 복잡한 히스토리를 정리하는 Simplify 모드와 merge 접기, 왼쪽에 고정할 수 있는 브랜치
- **대규모 리포지토리에서도 빠르게** - 백그라운드 commit-graph 색인 (약 10배 빠른 로딩), 스크롤 시 히스토리 자동 로드, 보이는 행만 서명 검증
- **완전한 Git 워크플로우** - 브랜치, merge, rebase, cherry-pick, revert, reset, stash, worktree, 태그, 리모트 작업 - 브랜치를 다른 브랜치 위로 드래그해 rebase 또는 merge하고, 마지막 작업 되돌리기
- **Interactive Rebase** - 키보드 조작과 드래그 순서 변경을 지원하고 그래프에서 만든 `fixup!`/`squash!`/`amend!` 커밋도 접어 넣는 편집기, 또는 터미널에서 classic `git rebase -i`
- **충돌 예측 & 해결** - merge, rebase, cherry-pick, revert 실행 전에 충돌 파일을 미리 확인하고, VS Code 병합 편집기로 해결
- **내장 Diff 뷰어** - 사용 중인 VS Code 색 테마로 구문 강조, 이미지 diff, 그래프에서 보는 파일 기록, 파일/hunk/줄 단위 되돌리기
- **CI Pipelines** - 커밋마다 GitHub Actions와 GitLab CI 상태를 표시하고, 실행별 job, step, 로그 확인과 재실행, 취소 지원
- **고급 Git 도구** - Git Flow, Bisect, LFS 파일 잠금, 서브모듈, 통계, dangling 커밋 복구가 포함된 Reflog

---

## 기능

### 커밋 그래프 & 히스토리

<p>
  <img src="resources/simplify.gif" alt="그래프를 Simplify로 줄이고 merge 접기" width="49%" />
  <img src="resources/file_history.gif" alt="파일을 바꾼 커밋을 넘겨 보기" width="49%" />
</p>

![release 브랜치를 고정해 develop 옆 레인으로 옮기는 모습](resources/pin_branches.gif)

| 기능              | 설명                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------- |
| **Simplify & Merge 접기** | Simplify는 일직선 구간을 숨기고 브랜치 끝, merge, 분기점만 유지; merge를 개별(점 클릭 또는 ←/→) 또는 한 번에 모두 접기, 숨겨진 커밋은 `+N` 배지로 표시 |
| **자리에 맞춘 배지** | 브랜치와 태그가 칸에 다 들어가지 않는 커밋은 앞의 몇 개와 나머지의 종류별 개수(`+3`)를 표시해 메시지가 가려지지 않음; 개수에 호버하거나 클릭하면 목록이 나오고, 행의 배지처럼 사용 가능 |
| **열 너비 조절**  | 작성자, SHA, 날짜 열 앞의 선을 끌어 너비를 조절하고, 더블클릭하면 원래 너비로 돌아감 |
| **메시지 따라가기** | 그래프가 넓으면 스크롤할 때 그래프를 옆으로 움직여 커밋 메시지가 계속 보이게 함. 이런 그래프에서 검색창 옆에 나타나는 핀 버튼으로 끌 수 있음 |
| **브랜치 고정**   | `main`, `develop` 같은 브랜치를 그래프 맨 왼쪽 레인에 고정: 브랜치 우클릭 후 왼쪽에 고정을 선택하고, 왼쪽으로 이동/오른쪽으로 이동으로 순서 변경. 로컬 브랜치와 업스트림은 하나로 고정. 노드 위에 핀으로 표시하고 저장소별로 기억 |
| **Reflog 커밋**   | reflog에만 남은 커밋(rebase 전 원본 등)을 회색 선과 점선 노드로 그래프에 표시 (선택) |
| **커밋 정렬**     | Fork와 같은 위상순 정렬로 명확한 브랜치 히스토리 표시                                     |
| **네 가지 뷰**    | 그래프로 시각적 히스토리, Pipelines로 CI, Reflog로 git 참조 로그 탐색, 통계로 분석            |
| **커밋 상세**     | 커밋 클릭으로 메타데이터, 서명, 변경 파일, 추가·삭제된 줄 수, 전체 diff를 크기 조절 가능한 하단 패널에서 탭 또는 나란히 놓인 화면으로 확인, 부모 SHA에 마우스를 올리면 미리보기 카드 표시 |
| **마크다운 메시지** | 마크다운이 포함된 커밋 메시지를 상세 패널에서 서식 렌더링, 마크다운/일반 텍스트 토글 제공, 그래프 커밋 제목도 inline 마크다운으로 렌더링하고, 제목 뒤에 본문 앞부분도 표시 가능 (`gitGraphPlus.showCommitBody`, 기본 꺼짐) |
| **커밋 링크**     | 커밋 메시지의 이슈·PR·머지 리퀘스트 참조를 클릭 가능한 링크로 변환 - 리모트에서 GitHub, GitLab, Bitbucket, Azure DevOps, Gitea, Forgejo, Gitee 자동 감지 및 사용자 정의 정규식 규칙 지원 |
| **커밋 비교**     | 기준 커밋 선택 후 다른 커밋 클릭으로 비교 - 여러 커밋을 선택해 합쳐진 변경 패널 토글, 또는 커밋과 작업 트리 비교 |
| **검색**          | 메시지, 작성자, 해시, 브랜치, 태그, `HEAD`로 커밋 검색. 불러온 커밋만이 아니라 전체 기록에서 찾음 - 결과 하이라이트 및 Enter / Shift+Enter 탐색. 왼쪽 위의 현재 브랜치를 누르면 HEAD로 이동 |
| **파일 기록**     | 변경된 파일 우클릭으로 그 파일을 바꾼 커밋을 그래프에서 강조. 이름이 바뀐 이전 기록까지 이어지고, 커밋을 넘기며 각각의 변경 내용을 확인 |
| **키보드 탐색**   | 방향키로 그래프 선택 이동, Ctrl/Cmd로 첫 부모 또는 최신 자식으로 점프하며 돌아올 경로 기억. Ctrl/Cmd+1/2/3/4 뷰 전환, Ctrl/Cmd+F 검색, Ctrl/Cmd+R 새로고침 |
| **브랜치 필터**   | 현재 브랜치 또는 선택한 하나 이상의 브랜치에서 도달 가능한 커밋만 표시하거나, 로컬/리모트 소스로 필터링     |
| **미커밋 변경사항** | 미커밋 변경사항을 파일 수와 함께 가상 노드로 표시하며, 스크롤해도 맨 위에 계속 보입니다. 마우스를 올리면 staged, 수정, 추가, 삭제된 파일 수를 보여 줍니다. 클릭 시 VS Code SCM 뷰를 열어 스테이징 및 커밋이 가능합니다. |
| **Worktree의 변경**      | 다른 worktree의 미커밋 변경사항을 그 worktree가 checkout한 커밋 위에 표시하고, rebase 중이거나 detached HEAD이면 함께 표시. 클릭하면 바뀐 파일과 diff를 보고, 더블클릭하면 worktree를 열기 |
| **Push 상태**     | 로컬 전용 커밋은 파란 점 (push 안 됨), 리모트 전용 커밋은 회색 점 (리모트가 앞서감)       |

### 브랜치 & 태그 관리

<p>
  <img src="resources/interactively_rebase.gif" alt="interactive rebase에서 커밋 순서 변경" width="49%" />
  <img src="resources/drag_merge.gif" alt="브랜치를 다른 브랜치로 드래그해 merge한 뒤 되돌리기" width="49%" />
</p>

<p>
  <img src="resources/reset.png" alt="브랜치에서 빠질 커밋을 보여 주는 reset 창" width="49%" />
  <img src="resources/clean_up_branches.png" alt="merge된 브랜치 정리" width="49%" />
</p>

| 기능                     | 설명                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------- |
| **브랜치 작업**          | 브랜치 생성, 이름 변경, 삭제, checkout; 커밋을 detached HEAD로 checkout; checkout하거나 하지 않고 브랜치를 리모트로 fast-forward. 삭제하기 전에 그 브랜치에만 있는 커밋을 표시 |
| **브랜치 정리**          | 기본 브랜치에 merge되었거나 리모트 브랜치가 사라진 로컬 브랜치를 한꺼번에 삭제: 툴바 메뉴나 사이드바의 브랜치 뷰에서 실행 |
| **브랜치 툴바**          | 버튼 하나로 여는 메뉴: 현재 브랜치를 기준으로 브랜치나 worktree 생성, 현재 커밋에 태그 생성, Lean Sync (현재 브랜치를 default 브랜치 위로 rebase), Lean Finish (default 브랜치에 merge), Git Flow, GitHub Flow, GitLab Flow용 하위 메뉴. Lean Sync와 Lean Finish는 Git Flow를 설정하지 않은 저장소에만 표시 |
| **Amend**                | 컨텍스트 메뉴에서 마지막 커밋 수정(amend): 스테이징된 변경 포함, 메시지 편집, 날짜나 작성자 재설정 |
| **Merge**                | Default (가능하면 fast-forward), `--no-ff`, squash merge 전략, merge 후 push 및 소스 브랜치 삭제 옵션 |
| **Rebase**               | 브랜치나 커밋 위로 rebase하거나, 브랜치, 여러 커밋 선택 또는 root 커밋에서 interactive rebase 시작: 드래그 순서 변경, 커밋별 액션 (pick, reword, edit, squash, fixup, drop), drop 경고, `fixup!`/`squash!`/`amend!` 커밋을 대상에 접어 넣는 autosquash 토글을 갖춘 키보드 조작형 편집기. 선택적 classic 모드는 통합 터미널에서 `git rebase -i` 실행 (`gitGraphPlus.interactiveRebase.mode`) |
| **드래그 Rebase/Merge**  | 그래프에서 한 브랜치를 다른 브랜치 위로 드래그하여 대상 위로 rebase하거나 대상에 merge  |
| **Squash Commits**       | 그래프에서 연속된 여러 커밋을 선택해 하나로 합치기                                      |
| **Fixup / Squash / Amend 커밋** | 스테이징된 변경을 컨텍스트 메뉴에서 임의 커밋의 `fixup!` 또는 `squash!` 커밋으로 생성하거나, 메시지까지 바꾸는 `amend!` 커밋으로 생성 (스테이징된 변경은 선택), autosquash 준비 |
| **Cherry-pick & Revert** | 특정 커밋 적용 또는 되돌리기 (한 개 또는 여러 개 동시 선택), `--no-commit` 옵션 포함; merge 커밋은 첫 번째 부모 기준으로 처리 |
| **Reset**                | soft, mixed, hard 모드로 임의의 커밋으로 reset                                          |
| **마지막 작업 되돌리기** | 툴바 메뉴에서 마지막 커밋, amend, merge, pull, rebase, cherry-pick, revert, reset, checkout을 되돌림. 빠지거나 돌아올 커밋을 먼저 보여 주며, 커밋하지 않은 변경은 유지하고, 한 번 더 되돌리면 원래대로 돌아감 |
| **태그**                 | 경량 또는 주석 태그 생성; 태그 상세 보기, 고른 리모트(또는 전체)에 push하며 아직 없는 커밋을 먼저 push 가능; 로컬 또는 고른 리모트에서 삭제. 태그 배지의 구름은 리모트에도 있다는 표시 |
| **Upstream 추적**        | upstream 설정 기반 로컬/리모트 브랜치 자동 매칭, Set Upstream 대화상자                  |

### 리모트 작업

![브랜치 배지의 pull request 상태와, 배지 개수에 접혀 있던 태그](resources/pull_requests.png)

| 기능                    | 설명                                                                     |
| ----------------------- | ------------------------------------------------------------------------ |
| **Fetch / Pull / Push** | Checkout하지 않은 로컬 브랜치도 push 가능, 리모트 선택 다이얼로그 및 진행 상태 알림 - 리모트가 하나뿐이면 fetch는 다이얼로그 생략. Fetch는 모든 태그를 가져오고, 리모트와 다른 태그가 있으면 리모트의 것으로 바꿀 태그를 선택 가능 |
| **여기까지 Push**       | 브랜치(checkout하지 않은 것도 가능)를 선택한 커밋까지만 push하고 이후 커밋은 로컬에 유지 |
| **리모트 관리**         | 툴바 메뉴에서 리모트 추가, URL 수정, 제거, 브라우저에서 열기         |
| **강제 Push**           | `--force-with-lease` (안전) 또는 `--force` (강제) 모드, 시각적 경고 표시 |
| **브랜치의 Pull Request** | 브랜치 배지에서 pull request(merge request)가 열림, 초안, merge됨(squash merge 포함), 닫힘 중 무엇인지, 충돌이나 수정 요청이 있는지 확인하고 클릭해 브라우저로 열기 - GitHub, GitLab 지원 |
| **Pull Request 생성** | 그래프나 사이드바의 브랜치 메뉴에서 pull request(merge request) 생성 페이지를 브라우저로 열기 - GitHub, GitLab, Bitbucket, Azure DevOps, Gitea, Forgejo, Gitee 지원 |
| **리모트 Checkout**     | 로컬 트래킹 브랜치 생성 다이얼로그와 함께 리모트 브랜치 checkout         |
| **Pull 제안**           | 리모트보다 뒤처진 브랜치 checkout 시 자동 pull 제안                      |
| **사용자 정보**         | git이 사용할 `user.name`/`user.email`을 이 리포지토리 또는 전역으로 확인 및 수정 |

### 충돌 해결

![충돌할 파일을 미리 확인하고, 병합 편집기에서 해결한 뒤 merge 계속하기](resources/conflict.gif)

| 기능                 | 설명                                                  |
| -------------------- | ----------------------------------------------------- |
| **충돌 예측**        | Merge, rebase, cherry-pick, revert 모달에서 hover 시 충돌 예상 파일을 작업 실행 전에 미리 표시하고, 클릭하면 목록을 열어 둠 |
| **충돌 배너**        | 충돌 파일과 상태를 표시. 파일별로 해결 완료로 표시(자동 스테이징)한 뒤 작업을 계속하거나, 확인 후 중단 |
| **에디터 연동**      | 충돌 파일 클릭으로 VS Code 3-way 병합 편집기에서 열기 (`git.mergeEditor` 설정 반영) |

### Diff 뷰어

![Diff Viewer](resources/diff.png)

<p>
  <img src="resources/diff_reverse.gif" alt="커밋에서 한 줄만 되돌리기" width="49%" />
  <img src="resources/image_diff.gif" alt="이미지 두 버전을 스와이프와 겹쳐 보기로 비교" width="49%" />
</p>

| 기능                | 설명                                                                              |
| ------------------- | --------------------------------------------------------------------------------- |
| **파일 트리**       | 변경 파일을 트리(단일 하위 폴더 압축) 또는 목록으로 표시, 파일 아이콘과 테마 색상 상태 배지 (Added, Modified, Deleted, Renamed, Copied), 경로/이름/상태 정렬, 파일별 추가·삭제 줄 수 (기본 꺼짐), 방향키 탐색 |
| **구문 강조**       | Shiki 기반 - 현재 VS Code 색 테마(색, 굵게, 기울임, 밑줄)와 설치된 언어 문법을 사용, inline 또는 나란히 보기 모드, 수정된 줄 안에서 바뀐 문자 강조 |
| **이미지 Diff**     | 이미지 변경사항을 나란히 보기, 스와이프, 오니언 스킨으로 비교                     |
| **Patch 내보내기**  | 임의의 커밋 또는 그 안의 선택한 파일/폴더를 `.patch` 파일로 저장                  |
| **파일 메뉴**       | 파일 우클릭으로 파일 열기, VS Code에서 변경사항 보기, 설정된 외부 diff 도구(`git difftool`)로 열기 (커밋 하나, 여러 커밋 비교 모두 가능), OS 파일 탐색기에서 보기, 절대 경로 또는 저장소 기준 상대 경로 복사 |
| **미리보기** | Markdown 파일을 우클릭해 그 커밋 시점의 내용을 미리보기. HTML을 제외한 다른 파일은 선택형 뷰어를 추가하는 확장이 있을 때 사용 가능 |
| **변경 되돌리기**   | 커밋의 파일 전체, 단일 hunk, 또는 거터에서 선택한 줄을 작업 트리에 되돌리고, 선택한 줄을 복사 - diff에서 바로 |
| **인코딩**          | UTF-8이 아닌 파일(EUC-KR, Shift_JIS 등)을 설정 가능한 대체 인코딩으로 표시 (`gitGraphPlus.diffEncoding`) |

### Stash & Worktree

<p>
  <img src="resources/stash.png" alt="그래프에서 stash 메뉴" width="49%" />
  <img src="resources/worktree.png" alt="worktree 추가" width="49%" />
</p>

![다른 worktree의 미커밋 변경사항과 그중 한 파일의 diff](resources/worktree_changes.png)

| 기능                | 설명                                                                      |
| ------------------- | ------------------------------------------------------------------------- |
| **Stash**           | 저장, 적용, pop, 삭제 - untracked 파일 및 keep-index 옵션 포함; stash에서 브랜치 생성; 개별 파일/폴더 복원; VS Code multi-diff 에디터로 보기 |
| **그래프 내 Stash** | 커밋 그래프에 stash 항목이 배지로 표시되며 전용 컨텍스트 메뉴 제공        |
| **Worktree**        | 목록, 추가 (새 브랜치 또는 기존 브랜치, 기본 위치 `<repo>-worktrees/`), 제거, 정리, 커밋 그래프 컨텍스트 메뉴에서 바로 생성, 다른 worktree의 브랜치를 열지 않고 pull (fast-forward만), 새 창에서 열기 및 파일 탐색기에서 표시, 연결된 브랜치 정리 |

### Pipelines

![실패한 커밋에서 로그의 오류로 이동하고, 실패한 job 재실행](resources/pipelines_rerun.gif)

| 기능                | 설명 |
| ------------------- | ---- |
| **그래프 내 상태**  | 커밋 옆에 GitHub Actions와 GitLab CI 상태 표시. 마우스를 올리면 실행 목록을 보고, 클릭하거나 커밋 컨텍스트 메뉴에서 해당 실행을 열기 (메뉴에서는 브라우저로도 가능). 오래된 커밋의 상태는 스크롤해서 보일 때 조회 (GitHub은 로그인 필요) |
| **Pipelines 화면**  | 원격의 전체 실행을 브랜치·커밋 제목·해시로 검색하고 브랜치·태그·PR·상태로 필터링. push하거나 새 태그를 올리면 자동으로 갱신 |
| **Job 다이어그램**  | 실행의 job을 카드로, 선행 관계를 선으로 표시. GitHub은 워크플로 파일을 따르며 아직 시작하지 않은 job도 보이고, GitLab은 stage별로 표시. 카드에 마우스를 올리면 관련된 job만 강조 |
| **Job 로그**        | job을 클릭하면 다이어그램 아래에 로그가 열리고 실패한 step부터 표시. 검색, 오류 줄 사이 이동, step별 접기, 줄 바꿈, 원래 색상 표시 지원 |
| **재실행 & 취소**   | job 하나, 실패한 job만 또는 전체 재실행, 실행 취소 (GitLab은 job 하나만 취소하거나 수동 job 시작도 가능, 쓰기 권한이 있는 리포지토리) |
| **이전 시도 보기**   | 재실행한 pipeline에 몇 번째 시도인지 표시하고, 제목 옆에서 이전 시도를 골라 그때의 job과 로그 확인 (GitLab은 재시도한 job의 로그에서도 이전 시도 선택 가능) |
| **로그인**          | VS Code의 GitHub 계정, `gh`나 `glab`, Git에 저장된 로그인을 사용하며 공개 GitHub, GitLab 리포지토리는 로그인 없이도 표시 |

### 고급 도구

<p>
  <img src="resources/flow_init.png" alt="워크플로 선택" width="49%" />
  <img src="resources/gitflow.gif" alt="Git Flow로 hotfix 완료" width="49%" />
</p>

<p>
  <img src="resources/reflog.png" alt="Reflog 뷰" width="49%" />
  <img src="resources/reflog_commits.gif" alt="reflog 커밋에서 삭제된 브랜치 복구" width="49%" />
</p>

<p>
  <img src="resources/bisect.png" alt="진행 중인 bisect" width="49%" />
  <img src="resources/stats.png" alt="커밋 통계" width="49%" />
</p>

| 기능           | 설명                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Git Flow**   | Git Flow, GitHub Flow, GitLab Flow 초기화, feature, bugfix, release, hotfix, support와 직접 정의한 종류의 브랜치 관리. 툴바나 커밋 컨텍스트 메뉴에서 시작하고 완료 ([git-flow-next](https://git-flow.sh) 필요, 메뉴에서 설치 가능) |
| **Git Bisect** | 시각적 bisect UI - 시작, good/bad 표시, skip, reset                                                                                     |
| **Git LFS**    | LFS 추적 파일에 배지 표시, 잠금/잠금 해제/강제 잠금 해제                                                                                |
| **여러 리포지토리** | 워크스페이스 안에 있는 리포지토리와 그 서브모듈을 찾아, 필터가 있는 툴바 드롭다운에서 전환 |
| **통계**       | 작성자별 커밋 통계 (아바타 포함), 요일×시간 활동 히트맵, 기간 선택(전체, 최근 1년, 1개월)                                                                                 |
| **Reflog**     | 시맨틱 컬러가 적용된 상세 액션(amend, squash 등)과 검색/액션 필터, 브랜치별 보기를 갖춘 git 참조 로그 탐색, 항목을 더블클릭해 커밋을 그래프에서 보기 - 과거 상태 복구 및 Dangling 커밋 감지 지원 |

### 소스 제어 사이드바

- **트리 뷰** - VS Code 소스 제어 패널에 Branches, Remotes, Tags, Stashes, Worktrees 트리 뷰 제공
- **전용 사이드바** - 뷰 헤더를 액티비티 바로 드래그해 별도 컨테이너로 분리 가능
- **그래프에서 표시** - 브랜치, 리모트 브랜치, 태그, stash를 클릭하면 그래프에서 표시, 우클릭으로 전체 컨텍스트 메뉴
- **브랜치 순서** - `main`, `master`, `develop`, `dev`, `trunk`를 먼저, 나머지 브랜치는 알파벳순으로 표시
- **리모트 폴더** - 리모트 브랜치도 Branches 뷰처럼 `/` 기준 폴더로 그룹화

### 외관 & 레이아웃

| 곡선, 기본 색 (`rounded`, `default`) | 직각 (`angular`) |
| :---: | :---: |
| <img src="resources/graph_rounded.png" alt="기본 색의 곡선 그래프 선" /> | <img src="resources/graph_angular.png" alt="직각 그래프 선" /> |

| 고대비 (`highContrast`) | 색각 이상 대응 (`colorblind`) |
| :---: | :---: |
| <img src="resources/graph_high_contrast.png" alt="고대비 색" /> | <img src="resources/graph_colorblind.png" alt="색각 이상 대응 색" /> |

| 커밋 상세: 탭 (`tabs`) | 커밋 상세: 통합 (`combined`) |
| :---: | :---: |
| <img src="resources/details_tabs.png" alt="탭으로 나눈 커밋 상세" /> | <img src="resources/details_combined.png" alt="변경 파일과 나란히 둔 커밋 상세" /> |

| 기능               | 설명 |
| ------------------ | ---- |
| **그래프 스타일**  | 레일과 머지 라인을 곡선 또는 직각 꺾임으로 표시 (`gitGraphPlus.graphStyle`) |
| **색 구성**        | 레일, 모달 pill, 태그·worktree 배지에 쓰는 기본 제공 팔레트 `default`, `highContrast`, `colorblind` (`gitGraphPlus.graphColorScheme`), 또는 직접 지정한 레일 팔레트 (`gitGraphPlus.graphColors`). 기본 팔레트는 라이트 테마에서 더 진한 색을 사용 |
| **브랜치 색상**    | 이름이 패턴과 일치하는 브랜치에 고정 색 지정 (`gitGraphPlus.branchColors`) |
| **커밋 상세 레이아웃** | 상세 정보와 변경 파일을 탭으로 나누고 diff를 패널에서 보거나, 둘을 나란히 두고 diff를 에디터에서 열기 (`gitGraphPlus.commitDetails.layout`) |
| **글꼴 & 크기**    | diff는 에디터의 글꼴과 크기를 그대로 따르고, 나머지 화면은 `editor.fontSize`에 맞춰 조금만 커지거나 작아짐 |
| **아바타 & 날짜** | 작성자명 옆에 Gravatar/GitHub 아바타, 오프라인용 로컬 생성 아바타, 또는 이름만 표시; 절대/상대/사용자 정의 형식 날짜 |
| **테마 & 언어**   | 라이트, 다크, 고대비 VS Code 테마 완벽 지원; 영어, 한국어, 중국어 간체 UI |

---

## 시작하기

### VS Code

1. [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=the0807.git-graph-plus)에서 설치. Cursor, VSCodium처럼 Open VSX를 쓰는 편집기는 [Open VSX](https://open-vsx.org/extension/the0807/git-graph-plus)에서 설치
2. Git 리포지토리가 포함된 폴더 열기
3. Git Graph+ 열기:
   - **명령 팔레트** - `Git Graph+ 열기` (영문: `Open Git Graph+`)
   - **SCM 제목 표시줄** 또는 **상태 표시줄** - git-merge 아이콘 클릭

> [!Tip]
> 더 나은 사용 경험을 위해 아래 VS Code 설정을 활성화하는 것을 권장합니다.
> - `git.autofetch: true` - 현재 브랜치의 리모트에서 주기적으로 fetch하여 그래프를 최신 상태로 유지 (`all`이면 모든 리모트)
> - `git.fetchPrune: true` - Fetch 시 삭제된 리모트 브랜치를 정리하여 그래프를 깔끔하게 유지

### Orca

1. [Orca Plugins](https://orca.dev/plugins/the0807/git-graph-plus)에서 설치: Orca의 Settings > Plugins에서 설치하거나 `orca plugin install the0807/git-graph-plus` 실행
2. Git 리포지토리가 있는 작업 공간 열기
3. Git Graph+ 열기:
   - **명령 팔레트** - `Git Graph+: Open`
   - **상태 표시줄** - 브랜치 아이콘 클릭
   - **오른쪽 사이드바** - Git Graph+ 패널에서 VS Code의 트리 뷰처럼 브랜치, 리모트, 태그, stash, worktree 표시

그래프와 기능은 VS Code와 같습니다. 다른 점은 다음과 같습니다.

| Orca에서는 | |
| --- | --- |
| **SSH 작업 공간** | 사이드바 패널에서 `~/.ssh/config`의 서버를 한 번 선택합니다. 비밀번호 없이 로그인되는 키나 agent가 필요합니다. 외부 diff 도구와 파일 관리자에서 보기는 로컬 리포지토리에서만 됩니다. Windows 서버는 지원하지 않습니다. |
| **페어링한 Orca 서버** | Orca는 플러그인이 그 서버에서 Git을 실행하게 해 주지 않으므로 Git Graph+가 직접 접속할 방법이 필요합니다. 사이드바 패널에서 그 서버의 셸을 여는 명령을 한 번 입력합니다. 예: `ssh -T -o ServerAliveInterval=15 my-server sh` 또는 `docker exec -i my-container sh`. 명령은 이 컴퓨터에서 실행되며 아무것도 묻지 않아야 합니다. 환경 변수는 일부만 전달되므로 `DOCKER_HOST`처럼 더 필요한 변수는 명령 안에서 설정하세요. Orca가 SSH로 설치한 서버는 SSH 작업 공간과 똑같이 동작합니다. 제한 사항도 같습니다. |
| **WSL 작업 공간** | 로컬처럼 설정 없이 열립니다. 배포판에 Git이 설치되어 있어야 합니다. 외부 diff 도구는 쓸 수 없고, Git Graph+ 밖에서 바뀐 내용은 약 5초 안에 표시됩니다. |
| **리모트 로그인** | Git Graph+가 비밀번호를 물어볼 수 없으므로 Git credential helper나 SSH agent를 사용합니다 |
| **자동 fetch** | Orca에는 없는 기능이라 내장되어 있습니다. 그래프가 보이는 동안 3분마다 현재 브랜치의 리모트에서 fetch하고(Auto Fetch에서 모든 리모트로 변경 가능), 리모트에서 삭제된 브랜치의 추적 브랜치도 정리합니다. 남겨 두려면 `git config --global fetch.prune false`를 실행합니다. 플러그인 설정의 Auto Fetch와 Auto Fetch Period에서 바꿀 수 있습니다. SSH agent가 키를 쓸 때마다 승인을 요청한다면 fetch할 때마다 승인 창이 뜨니, Auto Fetch를 끄거나 주기를 늘리세요. |
| **Pipelines** | GitHub 로그인 버튼이 없으므로 `gh`, `glab` 또는 Git에 저장된 로그인을 사용합니다. SSH와 WSL 작업 공간에서도 `gh`와 `glab`은 이 컴퓨터에 있어야 합니다. |
| **Pull request** | 브라우저에서 만들거나 merge하면 약 30초(로그인이 없으면 5분) 안에 배지에 표시됩니다. VS Code는 창으로 돌아오면 바로 확인하지만, Orca는 이를 플러그인에 알려주지 않습니다. |
| **충돌** | 충돌 파일은 Orca 편집기에서 열리며, 3-way 병합 화면은 없습니다 |
| **파일 미리보기** | Orca에는 플러그인이 파일의 미리보기를 여는 방법이 없어 지원하지 않습니다 |
| **터미널 명령** | classic rebase와 git-flow-next 설치는 명령을 실행하지 않고, 복사할 수 있게 보여 줍니다 |
| **색과 아이콘** | 화면은 Orca 테마를, diff는 Orca 편집기의 글꼴을 따르고, 구문 강조 색과 파일 아이콘은 내장된 것을 사용합니다 |
| **설정** | Orca 플러그인 설정의 Git Graph+에 있습니다. `branchColors` 같은 목록과 맵은 JSON으로 입력합니다. `showWorktreeChanges`, `showPullRequests`, `showCommitBody`, `dateSource`는 없으며, 다른 worktree의 변경사항과 pull request는 항상 표시되고, 그래프에 메시지 본문은 표시되지 않으며, 커밋 날짜는 작성자 날짜로 표시됩니다. |

---

## 설정

<details>
<summary>전체 설정</summary>

| 설정                                   | 기본값        | 설명                                                  |
| -------------------------------------- | ------------- | ----------------------------------------------------- |
| `gitGraphPlus.autoRefresh`             | `true`        | 리포지토리 변경 감지 시 자동 새로고침                 |
| `gitGraphPlus.timeout`                 | `60`          | Git 명령 중단 전 최대 대기 시간 (초). 네트워크를 쓰거나 리포지토리를 변경하는 명령은 항상 10분 이상 기다림                  |
| `gitGraphPlus.diffEncoding`           | `auto`        | UTF-8이 아닌 diff 내용을 표시할 인코딩 (예: `euc-kr`), `auto`는 `files.encoding`을 따름 |
| `gitGraphPlus.doubleClickCheckout.commitRow` | `true` | 커밋 행 더블클릭 시 Checkout (끄면 선택만 하고, Checkout은 context menu에 유지) |
| `gitGraphPlus.doubleClickCheckout.refBadge` | `true` | branch/tag badge 더블클릭 시 Checkout (끄면 badge도 일반 행 클릭처럼 동작) |
| `gitGraphPlus.initialCommitCount`      | `200`         | 첫 렌더링/새로고침 시 로드할 커밋 수 (큰 리포지토리는 낮추면 빨라짐) |
| `gitGraphPlus.autoLoadHistory`         | `true`        | 그래프, Pipelines 목록, 대화 상자의 커밋 목록에서 하단 근처로 스크롤하면 커밋이나 pipeline을 자동으로 더 불러오기 |
| `gitGraphPlus.showReflogCommits`       | `false`       | reflog에만 남은 커밋(rebase 전 원본 등)도 흐리게 표시, 그래프 검색바에서도 전환 가능 |
| `gitGraphPlus.showWorktreeChanges`     | `true`        | 다른 worktree의 미커밋 변경사항을 그래프에 표시, 그래프가 보이는 동안 5초마다 읽음 |
| `gitGraphPlus.autoWriteCommitGraph`    | `true`        | 저장소의 commit-graph 색인(`git gc`가 만드는 파일)을 백그라운드에서 생성/갱신해 큰 히스토리를 약 10배 빠르게 로딩, Git 2.37.2 이상, shallow clone과 비활성화한 저장소는 제외 |
| `gitGraphPlus.commitDetails.defaultTab` | `commit`     | 커밋 상세 패널을 열 때 처음 보여줄 탭. 다른 커밋을 선택하면 보던 탭 유지 (`commit`, `changes`) |
| `gitGraphPlus.commitDetails.layout`    | `tabs`       | 커밋 상세 레이아웃: `tabs`, 또는 상세 정보와 변경 파일을 나란히 보여주고 클릭하면 에디터에서 diff를 여는 `combined` |
| `gitGraphPlus.locale`                  | `auto`        | UI 언어 (`auto`, `en`, `ko`, `zh-cn`). commit, merge 같은 Git 용어는 번역하지 않음 |
| `gitGraphPlus.graphSortOrder`          | `topological` | 커밋 정렬 순서 (`topological`, `date`, `author-date`) |
| `gitGraphPlus.graphStyle`              | `rounded`     | 그래프 선 스타일 (`rounded` 곡선, `angular` 직각 꺾임) |
| `gitGraphPlus.interactiveRebase.mode`  | `ui`          | Interactive rebase 모드 (`ui` 시각적 편집기, `classic` 터미널에서 `git rebase -i`) |
| `gitGraphPlus.avatars`                 | `online`      | 작성자 아바타: `online` (Gravatar, noreply 이메일은 GitHub, 캐시됨; 없으면 `local` 아바타), `local` (생성된 픽셀 아바타, 네트워크 전송 없음), `off` (이름만) |
| `gitGraphPlus.dateType`               | `absolute`    | 그래프 날짜 열: `absolute` 날짜/시간 또는 `relative` 상대 시간 (예: "5분 전"), 마우스를 올리면 전체 날짜 표시 |
| `gitGraphPlus.dateSource`             | `author`      | 그래프와 커밋 목록에 표시할 커밋 날짜: `author` (처음 작성한 날짜) 또는 `committer` (amend, rebase 등으로 마지막에 다시 작성된 날짜, GitHub과 같음) |
| `gitGraphPlus.dateFormatPattern`      | `""`          | 절대 날짜 패턴, 예: `YYYY-MM-DD HH:mm` (`YYYY MM DD HH mm ss A` 등의 토큰, `[text]`는 그대로 출력). 비워 두면 로케일 형식 사용 |
| `gitGraphPlus.dateLocale`             | `""`          | 날짜 로케일 (예: `en-CA`), 비우면 VS Code 기본값 사용 |
| `gitGraphPlus.showSignatureStatus`     | `true`        | 그래프에 GPG/SSH 서명 상태 표시: 검증됨, 검증 안 됨, 잘못된 서명(서명 뒤에 커밋이 바뀌었거나 키가 폐기됨) |
| `gitGraphPlus.showPipelineStatus`      | `true`        | 그래프에 커밋별 CI 상태 표시. 리모트의 GitHub 또는 GitLab 호스트 API에 요청하며, 끄면 Pipelines 화면에서만 요청 |
| `gitGraphPlus.showPullRequests`        | `true`        | 그래프의 브랜치 배지에 pull request(merge request) 표시. 그래프가 보이는 동안 리모트의 GitHub 또는 GitLab 호스트 API에 30초마다, 로그인이 없으면 5분마다 요청 |
| `gitGraphPlus.animations`              | `true`        | 그래프, 메뉴, 대화상자, 패널이 열리거나 닫히거나 바뀔 때 애니메이션 사용. 시스템의 동작 줄이기 설정을 켜도 꺼짐 |
| `gitGraphPlus.renderMarkdownInGraph`   | `true`        | 그래프 커밋 제목에 inline Markdown (`code`, 굵게, 기울임, 취소선, 링크) 렌더링 |
| `gitGraphPlus.showCommitBody`          | `false`       | 그래프 커밋 제목 뒤 남는 자리에 메시지 본문의 앞부분을 흐리게 표시 |
| `gitGraphPlus.commitMessageLinks`      | `[]`          | 커밋 메시지 텍스트를 클릭 가능한 링크로 만드는 사용자 정의 `{ pattern, url }` 정규식 규칙 |
| `gitGraphPlus.autoDetectRepoLinks`     | `true`        | `repoLinkRemote`의 리모트 기반으로 `#123`과 `!123`을 이슈와 PR/MR로 자동 링크 (GitHub, GitLab, Bitbucket, Azure DevOps, Codeberg, Gitee, 호스트명에 `gitlab`, `gitea`, `forgejo` 포함, 또는 `repoLinkHosts`) |
| `gitGraphPlus.repoLinkHosts`           | `{}`          | 설치형 호스트를 `github`/`gitlab`/`gitea`(Forgejo 포함)/`bitbucket`(Data Center)으로 지정해 `#123`도 자동 링크, 예: `{ "lab.company.com": "gitlab" }` |
| `gitGraphPlus.repoLinkRemote`          | `""`          | 자동 링크가 열 이슈와 PR의 리모트, 예: fork에서는 `upstream`. 비워 두면 Git의 `checkout.defaultRemote`, `origin`, 첫 번째 리모트 순 |
| `gitGraphPlus.branchColors`            | `[]`          | 이름 패턴별 고정 브랜치 색 (정규식 → hex)             |
| `gitGraphPlus.graphColorScheme`        | `default`     | 레일, 모달 pill, 태그·worktree 배지에 쓰는 기본 제공 색: `default`, `highContrast`, `colorblind` |
| `gitGraphPlus.graphColors`             | `[]`          | 사용자 지정 레일 팔레트 (hex 문자열), 색 구성 대신 사용 |

</details>

### 작업 기본값

각 작업 대화상자의 기본 옵션을 `gitGraphPlus.defaults.*` 로 미리 설정할 수 있습니다 (VS Code나 Orca 설정에서 변경):

<details>
<summary>작업별 옵션</summary>

| 작업            | 옵션 (`gitGraphPlus.defaults.` 하위)                                                         |
| --------------- | -------------------------------------------------------------------------------------------- |
| **Push**        | `push.force`, `push.setUpstream`, `push.allTags`                                             |
| **Pull**        | `pull.rebase`, `pull.stash`                                                                  |
| **Fetch**       | `fetch.allRemotes`                                                                           |
| **Merge**       | `merge.mode`, `merge.pushAfter`, `merge.deleteSource`                                        |
| **드래그 Merge** | `dragMerge.mode`                                                                             |
| **Rebase**      | `rebase.autostash`, `rebase.pushAfter`                                                       |
| **Amend**       | `amend.keepMessage`, `amend.resetDate`, `amend.resetAuthor`, `amend.only`, `amend.pushAfter` |
| **Checkout**    | `checkout.dirty`                                                                             |
| **Create Branch** | `createBranch.checkout`, `createBranch.publish`                                              |
| **Create Tag**  | `createTag.push`                                                                             |
| **Cherry-pick** | `cherryPick.noCommit`, `cherryPick.pushAfter`                                                |
| **Revert**      | `revert.noCommit`, `revert.pushAfter`                                                        |
| **Reset**       | `reset.mode`                                                                                 |
| **Stash**       | `stashSave.includeUntracked`, `stashSave.keepIndex`                                          |
| **Delete Branch** | `deleteBranch.force`, `deleteBranch.deleteRemote`                                            |
| **Delete Tag**  | `deleteTag.deleteRemote`                                                                     |
| **Remove Worktree** | `removeWorktree.deleteBranch`                                                                |

</details>

---

## 요구 사항

- VS Code 1.86.0 이상 또는 Orca 1.4.318 이상
- Git이 설치되어 있고 PATH에서 사용 가능 (VS Code에서는 `git.path` 설정으로도 지정 가능) - 찾을 수 없으면 안내 메시지 표시
- 충돌 예측에는 Git 2.38 이상 필요

## 크레딧

- [Git Graph](https://github.com/mhutchie/vscode-git-graph), [Fork](https://git-fork.com/), [SourceGit](https://github.com/sourcegit-scm/sourcegit)의 UI/UX에서 아이디어를 얻었습니다
- 이 프로젝트는 [Git Graph](https://github.com/mhutchie/vscode-git-graph)의 코드를 사용하지 않으며, 모든 코드는 처음부터 새로 작성되었습니다
- 확장 아이콘: [VS Code Codicons](https://github.com/microsoft/vscode-codicons), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 라이선스
- 기본 파일 아이콘: [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme), [MIT](https://github.com/material-extensions/vscode-material-icon-theme/blob/main/LICENSE) 라이선스

## 변경 이력

[CHANGELOG.md](CHANGELOG.md)에서 릴리스 히스토리를 확인할 수 있습니다.

## 라이선스

[Apache-2.0](LICENSE)
