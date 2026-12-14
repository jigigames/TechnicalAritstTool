<p align="center">
  <img src="assets/jgai-emblem.png" width="110" alt="JGAi">
</p>

<h1 align="center">JGAi TA Tool</h1>

<p align="center">
  테크니컬 아티스트가 매일 쓰는 소소한 도구들을 <b>설치 없이 브라우저에서</b> 바로.<br>
  플립북 패커 · 노멀맵 변환기 · Niagara 계산기 · VAT 베이커 · 채널 패커
</p>

<p align="center">
  <a href="https://jigigames.github.io/TechnicalAritstTool/"><b>▶ 바로 사용하기</b></a> ·
  <a href="docs/USAGE.md">사용법</a> ·
  <a href="#english">English</a> ·
  <a href="https://github.com/jigigames/TechnicalAritstTool/issues">버그 / 기능 요청</a>
</p>

<p align="center">
  <img src="docs/images/hub-full.png" width="860" alt="JGAi TA Tool">
</p>

---

## 왜 만들었나

TA 일을 하다 보면 "이거 하려고 포토샵 액션 / 파이썬 스크립트 / 엑셀 시트를 또 찾아야 하나" 싶은 순간이 많습니다.
JGAi TA Tool은 그런 작은 일들을 **웹 페이지 하나**로 끝내려고 만든 도구 모음입니다.

- **무료 · 오픈소스 (MIT)** — 개인 · 상업 프로젝트 모두 자유롭게
- **설치 없음** — 링크만 열면 끝. 빌드 과정도 없는 순수 HTML/JS
- **업로드 없음** — 텍스처와 모델은 내 브라우저 안에서만 처리되고 서버로 나가지 않음
- **AI는 내 키로 (BYOK)** — 이미지 생성은 각자 API 키를 넣어 쓰고, 키는 브라우저에만 저장돼 AI 회사로 직접 전송
- **엔진 값까지** — Unreal(Niagara · 머티리얼) / Unity 설정값을 바로 복사해서 붙여넣기

## 도구

| | 도구 | 하는 일 |
|---|---|---|
| <img src="docs/images/flipbook-packer.png" width="220"> | **[플립북 텍스처 패커](https://jigigames.github.io/TechnicalAritstTool/flipbook-packer/)** | 시퀀스 프레임 → SubUV 아틀라스 (2의 거듭제곱 그리드 자동, 여백, 맞춤). 아틀라스 → 프레임 ZIP. 재생·블렌드 미리보기, Niagara Sub Image / Unity Tiles 값 출력 |
| <img src="docs/images/normal-map.png" width="220"> | **[노멀맵 변환기](https://jigigames.github.io/TechnicalAritstTool/normal-map/)** | 하이트맵 → 노멀맵 (Sobel / Scharr), DirectX ↔ OpenGL, 2채널(BC5) Z 복원, RNM 디테일 블렌드. 마우스로 조명을 돌려보는 라이팅 프리뷰 |
| <img src="docs/images/niagara-calc.png" width="220"> | **[Niagara 파라미터 계산기](https://jigigames.github.io/TechnicalAritstTool/niagara-calc/)** | 파티클 수 · 메모리, 중력·드래그 궤적 → Fixed Bounds, SubUV 재생속도, HEX → Linear Color(HDR), 오버드로우, Spawn Per Unit, 단위 변환 |
| <img src="docs/images/vat-baker.png" width="220"> | **[VAT 베이커](https://jigigames.github.io/TechnicalAritstTool/vat-baker/)** | 애니메이션 GLB(스키닝 · 모프 · 노드) → Position / Normal VAT (16bit PNG) + VAT UV 메시 GLB + Unreal Custom 노드 HLSL. 원본과 VAT 재생을 나란히 놓고 검증 |
| <img src="docs/images/channel-packer.png" width="220"> | **[채널 패커](https://jigigames.github.io/TechnicalAritstTool/channel-packer/)** | 그레이스케일 맵 → RGBA 한 장 (Unreal ORM · MRA · Unity MaskMap 프리셋). 채널 분리. 알파 0 영역 RGB 보존 PNG |
| <img src="docs/images/ai-texture.png" width="220"> | **[AI 텍스처 생성기 (BYOK)](https://jigigames.github.io/TechnicalAritstTool/ai-texture/)** | 내 OpenAI / Gemini 키로 타일 텍스처 · 하이트맵 · 플립북 시트 · 데칼 생성 → 노멀맵 · 플립북 · 채널 패커로 원클릭 전달. 타일링 보정 |

도구별 자세한 사용법과 엔진 연결 방법은 **[docs/USAGE.md](docs/USAGE.md)** 에 있습니다.

## JGAi 애니메이션 파이프라인과 함께 쓰기

```
휴대폰 영상 ──▶ JGAi MotionAI ──▶ 애니메이션 GLB ──▶ VAT 베이커 ──▶ Niagara / 머티리얼
              (모션캡처 장비 없이)                  (본 없이 GPU 재생)   (군중 · 배경 캐릭터)
```

JGAi MotionAI(모션캡처 없이 영상으로 게임 애니메이션을 만드는 로컬 도구)가 내보내는 미리보기 GLB를
VAT 베이커에 그대로 넣으면, 스켈레톤 없이 정점 셰이더만으로 재생되는 군중 · 배경용 애니메이션이 됩니다.

## 로컬에서 실행

인터넷 없이도 동작합니다 (three.js는 저장소에 포함).

```powershell
git clone https://github.com/jigigames/TechnicalAritstTool.git
cd TechnicalAritstTool
python -m http.server 8765
```

→ http://localhost:8765 . 1 · 2 · 3 · 5번 도구는 `index.html` 더블클릭으로도 열립니다. VAT 베이커만 ES 모듈이라 로컬 서버가 필요해요.

## 구조

```
index.html            허브 페이지
shared/               공용 스타일 · 헬퍼 (드롭존, ZIP 쓰기, 8/16bit PNG 인코더)
flipbook-packer/      01 플립북 텍스처 패커
normal-map/           02 노멀맵 변환기
niagara-calc/         03 Niagara 파라미터 계산기
vat-baker/            04 VAT 베이커 (vendor/three = three.js r170, MIT)
channel-packer/       05 채널 패커
ai-texture/           06 AI 텍스처 생성기 (BYOK)
docs/                 사용법 · 스크린샷
```

각 도구는 `index.html` + `app.js` 두 파일로 독립돼 있어서, 필요한 폴더만 떼어 써도 됩니다.

## 기여 · 피드백

"이런 도구도 있으면 좋겠다", "이 값이 엔진이랑 다르다" — [Issues](https://github.com/jigigames/TechnicalAritstTool/issues)에 남겨주세요. PR도 환영합니다.

## 라이선스

[MIT](LICENSE) © JIGI Games (JGAi). three.js는 [MIT](vat-baker/vendor/three/LICENSE).

---

<a id="english"></a>

## English

**JGAi TA Tool** is a free, open-source set of small browser tools for technical artists. No install, no sign-in, no upload — everything runs locally in your browser.

- **Flipbook Packer** — frame sequence ⇄ SubUV atlas, playback preview, Niagara / Unity sheet settings
- **Normal Map Converter** — height → normal, DirectX ⇄ OpenGL, BC5 Z reconstruction, RNM detail blend, interactive lighting preview
- **Niagara Calculator** — particle counts, trajectory → Fixed Bounds, SubUV rates, sRGB → linear HDR colors, overdraw, spawn-per-unit
- **VAT Baker** — animated GLB (skinned / morph / node) → 16-bit position & normal VAT + VAT-UV mesh + Unreal HLSL, verified side by side
- **Channel Packer** — ORM / MRA / Unity MaskMap packing and channel splitting
- **AI Texture Generator (BYOK)** — bring your own OpenAI / Gemini key; tileable textures, height maps, flipbook sheets, decals, sent straight into the other tools. Your key stays in your browser and goes only to the provider.

**[Open the tools →](https://jigigames.github.io/TechnicalAritstTool/)** · MIT licensed · by JIGI Games (JGAi)
