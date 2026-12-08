import { createServer } from 'node:http';

export async function startDemo(): Promise<{ url: string; close(): void; posts(): number }> {
  let posts = 0;
  const server = createServer((req, res) => {
    const address = server.address();
    if (
      !address ||
      typeof address === 'string' ||
      req.headers.host !== '127.0.0.1:' + address.port
    ) {
      res.writeHead(400).end();
      return;
    }
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    const role = /(?:^|; )pane_role=(reviewer|staff)(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    const action = /^\/(reviewer|staff|logout)$/.exec(pathname)?.[1];
    if (req.method === 'POST' && action) {
      posts++;
      res
        .writeHead(303, {
          location: '/',
          'set-cookie':
            'pane_role=' +
            (action === 'logout' ? '; Max-Age=0' : action) +
            '; Path=/; HttpOnly; SameSite=Strict',
        })
        .end();
      return;
    }
    if (pathname !== '/' || req.method !== 'GET') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy':
        "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'",
    })
      .end(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>나란히 데모</title><style>
*{box-sizing:border-box}body{font:16px system-ui;background:#f1f5f9;color:#172334;margin:0;padding:24px}
main{max-width:42rem;margin:auto;background:white;border:1px solid #dbe4ef;border-radius:20px;padding:clamp(18px,4vw,36px)}
small{color:#315495;font-weight:700}h1{font-size:clamp(24px,4vw,36px);margin:10px 0}
p{line-height:1.6}form{display:inline-block;margin:4px}
label{display:block;margin:12px 4px}input{font:inherit;max-width:100%;padding:8px}button{background:#294277;color:#fff;border:0;border-radius:8px;padding:12px;cursor:pointer;font:inherit}
</style><main><small>나란히 데모 · 테스트 계정</small><h1>계정별 권한 비교</h1>
<p>같은 페이지라도 로그인한 역할에 따라 다른 화면이 나와요.</p>
<p id="role"><strong>${role === 'reviewer' ? '결재자' : role === 'staff' ? '일반 직원' : '로그인 안 됨'}</strong></p>
<p id="capability">${role === 'reviewer' ? '결재 문서 검토 가능' : role === 'staff' ? '내가 작성한 문서만 표시' : '아래에서 가짜 역할을 선택해 보세요.'}</p>
<form method="post" action="/reviewer"><button>결재자로 로그인</button></form>
<form method="post" action="/staff"><button>직원으로 로그인</button></form>
<form method="post" action="/logout"><button>로그아웃</button></form>
<hr><h2>동작 동기화 예제</h2>
<label for="sample-search">검색어</label>
<input id="sample-search" type="search" placeholder="예: 반응형 테스트">
<button id="sample-preview" type="button" popovertarget="sample-popover">미리보기</button>
<div popover id="sample-popover">이 미리보기는 제출이나 저장을 하지 않아요.</div>
</main></html>`);
  });
  return await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Cannot start local demo'));
        return;
      }
      resolve({
        url: 'http://127.0.0.1:' + address.port + '/',
        close: () => server.close(),
        posts: () => posts,
      });
    });
  });
}
