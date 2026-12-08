<div align="center">
  <img src="src/assets/icon.png" width="112" height="112" alt="나란히 앱 아이콘" />
  <h1>나란히</h1>
  <p><strong>여러 기기와 계정의 웹 화면을 한눈에, 나란히.</strong></p>
  <p>반응형 레이아웃부터 계정별 권한·다크 모드까지 한 창에서 비교하는 macOS 우선 데스크톱 앱</p>
  <p>Electron 45 · React 19 · TypeScript · Tailwind CSS</p>
  <p>
    <a href="#주요-기능">주요 기능</a> ·
    <a href="#설치">설치</a> ·
    <a href="#단축키-및-조작">단축키 및 조작</a> ·
    <a href="#개발-및-검증">개발 및 검증</a> ·
    <a href="#프로젝트-구조">프로젝트 구조</a> ·
    <a href="#제한-사항">제한 사항</a>
  </p>
</div>

---

> [!NOTE]
> 현재 로컬 환경에서 개발 중인 프로젝트이며, 아직 정식 릴리즈 단계가 아닙니다. 기능과 구조는 예고 없이 변경될 수 있습니다.

## 주요 기능

- **반응형 기기 비교:** `Galaxy S25`, `iPhone 17`, `iPad Pro 11″ (M4)`, `MacBook Air 13″ (M1)` 등 기기·폴더블·사용자 정의 프리셋을 가로 한 줄에 배치해 비교
- **동작 동기화:** 스크롤·클릭·입력·페이지 이동을 항목별로 실시간 재현하고, 동일 프로필의 중복 폼 제출과 데이터 변경 요청(`POST`·`PUT`·`PATCH`·`DELETE`)은 자동 차단
- **계정 비교:** 독립된 로컬 프로필(`프로필 A`, `프로필 B`, `임시 게스트`)로 같은 페이지의 로그인 상태와 권한 차이 대조
- **프레임별 환경 설정:** 각 프레임의 색상 모드(자동·라이트·다크)와 User-Agent를 개별 지정해 동시 검수
- **화면 제어 · 폴더블 검수:** 프레임별 회전, 폴더블 접힘·펼침 전환 및 접힘 가이드선 표시, 드래그 순서 변경, 배율 조절 지원
- **통합 콘솔 · 개발자 도구:** 전체 프레임 로그 수집·필터링·검색 및 프레임별 독립 개발자 도구·요소 검사 실행
- **전체 · 개별 PNG 캡처:** 화면 밖 프레임까지 기기명·뷰포트 헤더를 포함해 한 장으로 저장하거나 프레임별 개별 저장

## 설치

현재 macOS(Apple Silicon·Intel)만 지원하며, Windows는 추후 지원 예정입니다.

1. [Releases](https://github.com/nunch-dev/naranhi/releases/latest)에서 Mac에 맞는 DMG 다운로드
   - Apple Silicon(M1 이후): `Naranhi-<버전>-arm64.dmg`
   - Intel: `Naranhi-<버전>-x64.dmg`
2. DMG를 열고 `Naranhi`를 `응용 프로그램` 폴더로 드래그
3. 첫 실행 시 Gatekeeper 허용 (아래 중 하나)
   - `Naranhi` 실행 → 경고 닫기 → **시스템 설정 › 개인정보 보호 및 보안**에서 **그래도 열기** 클릭
   - 터미널에서 다운로드 격리 속성 제거:

     ```sh
     xattr -dr com.apple.quarantine /Applications/Naranhi.app
     ```

> Apple 공증 없이 ad-hoc 서명으로 배포하므로 첫 실행 시 "확인되지 않은 개발자" 경고가 표시됩니다. 자동 업데이트는 지원하지 않으며, 새 버전은 Releases에서 다시 내려받아 덮어씁니다.

### 소스에서 빌드

Node.js `24` 이상과 pnpm `12.16.1`이 필요합니다. 직접 빌드한 앱은 다운로드 격리 속성이 없어 Gatekeeper 허용 없이 실행됩니다.

```sh
pnpm install --frozen-lockfile
pnpm start          # 바로 실행
pnpm run dist:mac   # release/에 .app·DMG·ZIP 생성
```

> HTTP/HTTPS 주소를 지원하며, 스킴 생략 시 `localhost`·루프백은 `http://`, 그 외에는 `https://`로 연결합니다.

## 단축키 및 조작

- **`⌘,`**: 설정 열기 · 닫기
- **`Esc`**: 설정 창 닫기
- **상단 바 드래그**: 가로 한 줄 내 프레임 순서 이동
- **우하단 그립 더블클릭**: 프레임 크기 초기화 (최소 360px)

## 개발 및 검증

| 명령                    | 설명                                                   |
| ----------------------- | ------------------------------------------------------ |
| `pnpm run dev`          | 개발 모드 실행 (`electron-vite dev`)                   |
| `pnpm run build`        | `out/`로 앱 빌드 (`electron-vite build`)               |
| `pnpm run typecheck`    | TypeScript 타입 검사 (`tsc --noEmit`)                  |
| `pnpm run lint`         | 린트 검사 (`oxlint --deny-warnings`)                   |
| `pnpm run format`       | 코드 포매팅 적용 (`oxfmt`)                             |
| `pnpm run check`        | 타입 검사 · 린트 · 포맷 일괄 검증                      |
| `pnpm test`             | 단위 테스트 실행 (`node --test "src/tests/*.test.ts"`) |
| `pnpm run test:desktop` | Electron 데스크톱 통합 검증 (GUI 환경 필요)            |
| `pnpm run dist:mac`     | macOS용 DMG·ZIP 패키징 (`release/`, ad-hoc 서명)       |

### 릴리스

- `package.json`의 `version`을 올리고 같은 버전의 `v<버전>` 태그를 push하면 GitHub Actions(`.github/workflows/release.yml`)가 검증·패키징 후 Release **초안**에 DMG·ZIP 업로드
- 초안 내용을 확인한 뒤 GitHub에서 직접 게시

## 프로젝트 구조

- `src/main/`: Electron 메인 프로세스, 설정 저장, 전체 PNG 캡처
- `src/renderer/`: React + Tailwind CSS 기반 앱 UI 및 컴포넌트
- `src/preload/`: 앱 셸 및 프레임 동작 동기화 preload 스크립트
- `src/shared/`: 기기 프리셋, 프레임 레이아웃 계산, 동기화·조건 규칙
- `src/assets/`: 앱 아이콘 원본(`icon.svg`) 및 macOS·Electron용 `icon.png`·`icon.icns`
- `src/tests/`: 단위 테스트
- `src/verify/`: 데스크톱 통합 검증 및 데모 스크립트
- `electron.vite.config.ts`: `electron-vite` 빌드·개발 설정
- `electron-builder.yml`: macOS 패키징·ad-hoc 서명·GitHub Releases 배포 설정
- `resources/mac/`: 앱 번들에 포함되는 macOS 현지화 파일(`ko.lproj/InfoPlist.strings`)

## 제한 사항

- **단일 Chromium 엔진:** 모든 화면을 내장 Chromium으로 렌더링하며, 기기 프리셋은 테스트용 CSS 뷰포트 근사치(실제 iOS Safari·삼성 인터넷·폴더블 힌지 API 미재현)
- **로컬 격리 및 보안:** 일반 웹 콘텐츠에 Node 권한·앱 IPC 미노출, 팝업·다운로드·사이트 권한 차단 및 프로필 로컬 전용 저장
- **동작 동기화 범위:** iframe·파일 첨부·복합 편집기 등 일부 인터랙션 미지원(테스트 계정·데이터 환경 사용 권장)

## 라이선스

[MIT](LICENSE)
