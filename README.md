# Pane Workbench

Sizzy의 사용 흐름을 참고해 독립적으로 만드는 개인용 반응형 테스트 브라우저. 특정 사이트 전용이 아니다. 제품 기능은 Pane Workbench 앱 안에서 제공한다. 앱 이름과 UI는 자체 제작했다.

밝은 브라우저형 작업 공간에서 상단 탭으로 계정 비교와 반응형 보기를 전환한다. 앱 색상은 웹페이지의 색상과 별개다.

## 실행 (macOS 우선)

Node.js 24 이상과 pnpm 12.16.1이 필요하다. 앱 코드는 메인 프로세스, 화면, preload 모두 TypeScript로 작성한다.

```sh
pnpm install --frozen-lockfile
pnpm start
```

| 보기 | 이 버전에서 할 수 있는 일 |
| --- | --- |
| 계정 비교 | 주소 하나를 두 화면에 열고 A/B 프로필로 각각 로그인 |
| 반응형 보기 | 기기 프리셋으로 최대 8개 화면을 동시에 비교. 한 줄에 배치하고 좌우 스크롤 |
| 폴더블 | 각 화면의 접기·펼치기 또는 두 상태를 한꺼번에 추가 |
| 화면마다 | 프로필 변경, 뒤로 가기, 개발자 도구, PNG 저장 |
| 빠른 검증 | **데모 열기** → 왼쪽 결재자·오른쪽 직원으로 로그인 → 왼쪽만 로그아웃 |

주소창은 HTTP/HTTPS를 받는다. 예: `localhost:3000`, `http://devbox:8080`, `https://example.com`. 스킴을 생략하면 localhost와 루프백은 HTTP, 나머지는 HTTPS를 사용한다. 앱이 자체 제공하는 데모는 루프백의 임의 포트에만 열리며 실제 계정이나 회사 서버를 쓰지 않는다.

## 기기 프리셋과 브라우저 버전

- **반응형 보기 → 기기 프리셋 → 화면 추가.** 휴대폰, 태블릿, 노트북, 데스크톱과 폴더블을 섞어 최대 8개를 열 수 있다. 화면 폭과 높이는 페이지의 CSS 뷰포트 기준이다. 프레임 오른쪽 아래를 드래그하면 가로세로 비율을 유지하며 미리보기만 확대·축소한다. 다른 프레임은 크기가 바뀌지 않는다. 방향키로 5%p씩 조절하고 더블클릭 또는 Home으로 기본 크기를 복원한다. 프레임은 한 줄에 배치된다. 아래 스크롤바나 트랙패드 좌우 스크롤로 이동한다. 화면 속 웹페이지의 스크롤은 별도로 동작한다. 계정 비교 모드는 종전의 두 열을 유지한다.
- **접힘·펼침 함께**는 기존 화면을 바꾸지 않고 두 상태를 추가한다. 카드 안의 **접기/펼치기**는 현재 페이지를 다시 열지 않고 뷰포트만 바꾼다.
- Galaxy Fold 1세대부터 Z Fold8 / Fold8 Ultra, Special Edition, TriFold와 iPhone Duo 및 Surface Duo 프리셋을 제공한다. 폴더블 수치는 [삼성 기기 사양](https://www.samsungmobilepress.com/articles/galaxy-z-fold8-ultra-fold8-flip8-perfected-every-way-living), [Apple iPhone Duo 사양](https://www.apple.com/iphone-duo/specs/) 등을 기준으로 환산한 **테스트용 근사치**다. OS 배율·주소창에 따라 실기기 CSS 크기는 달라진다. 힌지 간격·자세 감지 API·반쯤 접기·실제 Safari/삼성 인터넷은 재현하지 않는다.
- 모바일·태블릿은 카드의 **가로로/세로로** 버튼으로 회전한다. 폴더블은 회전 선택과 접힘 자세를 각각 바꿀 수 있다. 프레임 순서는 이름 왼쪽의 손잡이를 드래그하거나 하단 화살표로 옮긴다. 드래그 중 파란 선과 **N번째 자리** 표시는 놓일 위치를 뜻한다. 페이지를 다시 열지 않는다.
- **입력란 고르기 → 미리보기에서 입력란 직접 클릭.** 일반 HTTP(S) 사이트도 사용할 수 있다. 같은 주소(쿼리와 # 뒤 경로 포함)의 다른 화면에서 하나로 식별되는 텍스트 입력란만 연결된다. 연결된 입력란에 직접 타이핑하면 나머지 화면에 같은 값이 들어간다. CSS 선택자나 사이트 코드 수정은 필요 없다. 민감한 필드·로그인 폼·여러 개가 일치하는 필드는 건너뛰고 클릭이나 제출을 대신하지 않는다. 기본 꺼짐이며, **입력 동기화 끄기**로 중지할 수 있다.
- **동작 동기화**는 기본 꺼짐이다. **동기화 데모 → 동기화 켜기** 후 검색어를 입력하거나 **미리보기**를 눌러볼 수 있다. 자체 localhost 테스트 페이지에서는 텍스트 필드 또는 `<button type="button">`에 화면마다 같은 고유 `data-pane-sync` 값을 지정한다. 같은 URL의 반응형 화면에만 전달되며 제출 버튼, 민감한 입력란, 일반 사이트는 제외한다. 저장·삭제 등 부작용이 있는 버튼에는 표시를 추가하지 않는다.
- 상단에 실행 중인 Chromium 버전이 표시된다. 기기 프리셋이 브라우저 엔진이나 버전을 바꾸지는 않는다.

### 앱 안에서 Chrome·Safari 비교

1. **호환성 검사** 탭에서 주소와 화면 크기를 고르고 **비교 실행**을 누른다.
2. 실제 설치된 Google Chrome과 macOS Safari가 각각 열리고 캡처, 실행 버전, 실제 CSS 화면 크기, 페이지에서 관측된 웹 기능이 표시된다. Chrome은 임시 프로필로 실행한다. Safari는 WebDriver 검사 창이 열릴 수 있다.
3. Safari의 최초 설정은 **호환성 검사 → Safari 자동화 설정**에서 시작한다. **macOS에서 승인**을 누르면 시스템 인증으로 진행한다. 터미널에서 시작해도 비밀번호를 콘솔에서 받지 않으며, 비밀번호는 앱에 전달되지 않는다. 설정은 Safari 전체에 적용되며 [개발자 설정](https://developer.apple.com/documentation/safari-developer-tools/macos-enabling-webdriver)에서 끌 수 있다. 설정 후 Safari 테스트 창을 잠깐 열어 연결을 확인하고 닫는다. 이미 승인한 경우 **Safari 연결 확인**을 누르면 설정을 다시 변경하지 않고 연결만 확인한다. 한 브라우저가 실패해도 다른 쪽 결과는 표시한다.
4. **모바일 390 × 844**는 데스크톱 브라우저의 CSS 화면 크기 요청이다. Safari 창이 최소 크기로 제한되면 실제 크기를 표시한다. iOS Safari, 모바일 터치·키보드·주소창은 에뮬레이션하지 않는다. 실제 Safari가 없을 때 WebKit 테스트 빌드를 Safari라고 표시하지 않는다.

### 개발용 엔진 기능 검사와 폴리필 (선택 설치)

```sh
pnpm add -D playwright
pnpm exec playwright install chromium firefox webkit
pnpm compat --engines chromium,firefox,webkit
pnpm compat --engines chromium,webkit --fixture ./src/compat/probe.html --json
```

실제로 실행된 엔진 버전과 JS·CSS 기능 지원 여부를 출력한다. 로컬 HTML에 인라인 폴리필을 넣으면 적용 전후가 비교된다. 테스트 페이지에서 외부 요청은 차단하므로 CDN 스크립트는 로드되지 않는다. 선택한 Playwright 패키지에 묶인 엔진이 실행되며, 임의의 구버전을 자동으로 내려받지는 않는다. 특정 Chrome 버전이 필요하면 [Chrome for Testing](https://developer.chrome.com/docs/automation-and-testing) 실행 파일을 준비해 `pnpm compat --engines chrome-binary --chrome-executable "/절대/경로/Chrome"`으로 실행한다. [Playwright WebKit](https://playwright.dev/docs/browsers)은 iOS Safari 실기기 결과가 아니다.

## 프로젝트 구조

| 경로 | 역할 |
| --- | --- |
| `src/main/` | Electron 메인 프로세스와 로컬 데모 |
| `src/renderer/` | 앱 화면, 스타일, UI 동작 |
| `src/preload/` | 앱 화면과 미리보기의 IPC 연결 |
| `src/shared/` | 기기 프리셋, 프레임 계산, 입력 동기화 규칙 |
| `src/compat/` | 브라우저 호환성 검사와 예제 |
| `src/tests/` | 자동 테스트 |

빌드 도구는 `src/build.mjs`, 실행용 결과는 `dist/`에 있다. 저장소 루트에는 설정과 문서만 둔다.

## 검증

```sh
pnpm test
pnpm run build
pnpm run test:desktop
```

첫 명령은 URL 정책, 프로필 구분과 레이아웃 계산을 검증한다. 데스크톱 검증은 실제 Electron과 GUI 환경이 필요하다. 임시 Electron 프로필에서 로그인/로그아웃, 쿠키·로컬 스토리지 분리, 공유 모드, 창 리사이즈 전후 CSS 뷰포트, 8개 프리셋 추가·제거, 폴더블 전환을 검사한다.

## 경계와 다음 단계

- 일반 웹 콘텐츠에 Node 권한이나 앱 IPC를 주지 않는다. 사이트 권한, 팝업, 다운로드는 이 버전에서 거부한다. TLS 및 브라우저 보안 정책을 우회하지 않는다.
- 브라우저 프로필은 기기 안에만 저장된다. 임시 게스트를 고른 화면끼리는 앱이 실행되는 동안 같은 세션을 공유한다. 비밀번호 저장 기능은 없다.
- 브라우저 엔진은 Chromium 하나다. iOS Safari 실기기 테스트와 같지 않다. 팝업이나 외부 인증 브라우저가 필요한 SSO는 지원을 별도로 검토해야 한다.
- 다음 우선순위: 프로젝트별 주소·화면 프리셋, 명시적으로 켜는 스크롤 동기화, 앱 패키징. 클릭·입력은 결재/삭제 등의 의도치 않은 중복 실행을 피하려고 복제하지 않는다.
