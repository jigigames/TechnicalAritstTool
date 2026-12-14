# JGAi TA Tool — 사용법

모든 도구 공통:

- 파일은 **끌어다 놓거나 클릭**해서 넣습니다. 서버로 업로드되지 않아요.
- 처음 써보는 거면 각 도구의 **데모 버튼**부터 눌러보세요. 입력 파일 없이 결과를 바로 볼 수 있습니다.
- 저장 버튼은 PNG / ZIP / GLB를 바로 내려받습니다.

목차: [01 플립북 패커](#01-플립북-텍스처-패커) · [02 노멀맵 변환기](#02-노멀맵-변환기) · [03 Niagara 계산기](#03-niagara-파라미터-계산기) · [04 VAT 베이커](#04-vat-베이커) · [05 채널 패커](#05-채널-패커) · [FAQ](#faq)

---

## 01 플립북 텍스처 패커

![flipbook](images/flipbook-packer.png)

### 프레임 → 아틀라스

1. 시퀀스 이미지(`smoke_000.png` … `smoke_063.png`)를 한꺼번에 놓습니다. 파일명은 **자연 정렬**돼요 (`2 < 10`).
2. 필요하면 **프레임 선택**에서 시작 프레임 / N장마다 1장 / 최대 프레임으로 줄입니다.
   예) 120장을 2장마다 1장 → 60장
3. **그리드**는 기본 자동입니다. "2의 거듭제곱" 옵션이 켜져 있으면 셀 크기가 정수로 떨어지게 8×4, 8×8처럼 잡아요.
4. **아틀라스 크기**: 가로를 고르면 세로는 셀 비율에 맞춰 자동 계산됩니다.
5. **셀 안쪽 여백**: 밉맵에서 옆 프레임이 번져 보이면 2~4px 정도 주세요.
6. **아틀라스 PNG 저장** → 파일명에 그리드가 들어갑니다 (`T_Flipbook_8x4_2048.png`).

오른쪽 **엔진 설정값** 박스에 바로 쓸 값이 나옵니다.

| 엔진 | 넣을 곳 |
|---|---|
| Niagara | Sprite Renderer › Sub Image Size, Sub UV Animation 모듈 |
| UE 머티리얼 | FlipBook 노드 Rows / Columns |
| Unity | Particle System › Texture Sheet Animation › Tiles |

> ⚠ 노란 경고가 뜨면 아틀라스가 2의 거듭제곱이 아니거나 셀 크기가 소수라는 뜻이에요. 압축 · 밉맵 품질에 영향을 줍니다.

### 아틀라스 → 프레임

상단 **아틀라스 → 프레임** 탭에서 플립북 한 장을 넣고 열 / 행을 맞추면 재생해 볼 수 있어요. **프레임 ZIP 저장**으로 낱장을 뽑습니다.
파일명에 `8x4` 같은 표기가 있으면 그리드를 자동으로 읽습니다.

---

## 02 노멀맵 변환기

![normal](images/normal-map.png)

| 모드 | 언제 |
|---|---|
| 하이트 → 노멀 | 흑백 하이트 / 범프 맵에서 노멀맵을 만들 때 |
| DX ↔ GL 변환 | Unity · Blender용 노멀을 Unreal에 쓸 때 (또는 반대) |
| 2채널 Z 복원 | RG만 남은 노멀(BC5 등)을 RGB로 되돌릴 때 |
| 디테일 블렌드 | 베이스 노멀 위에 타일링 디테일 노멀을 얹을 때 (RNM) |

**규약 정리**: Unreal = **DirectX (Y−)**, Unity · Blender · Maya · Substance 기본 = **OpenGL (Y+)**.
라이팅 프리뷰에서 범프가 **들어가 보이면** 규약이 반대인 거예요. 출력 규약을 바꿔보세요.

하이트 → 노멀 팁:
- **강도**: 2~6에서 시작. 디테일이 뭉개지면 필터를 Scharr로 바꿔보세요.
- **사전 블러**: 노이즈가 많은 하이트맵(스캔, 사진)은 1~2px.
- **타일링 경계(wrap)**: 타일 텍스처면 켜기. 이음새에서 노멀이 튀지 않아요.
- **출력 알파에 하이트 저장**: 패럴랙스 / 테셀레이션용으로 한 장에 담을 때.
- 노멀맵을 하이트 모드에 넣으면 자동으로 감지해서 변환 모드로 바꿔줍니다.

정보 패널의 **평균 노멀 XYZ**가 (0, 0, 1)에서 많이 벗어나면 기울어진 노멀맵일 가능성이 있어요.

---

## 03 Niagara 파라미터 계산기

![niagara](images/niagara-calc.png)

값을 바꾸면 즉시 계산되고 입력값은 브라우저에 저장됩니다. 단위는 **Unreal 기본 (cm, 초)**.

| 계산기 | 쓰는 곳 |
|---|---|
| 파티클 수 / 메모리 | Spawn Rate · Lifetime · Burst → 피크 파티클 수, GPU 고정 할당량 |
| 궤적 → Fixed Bounds | Add Velocity in Cone + Gravity + Drag로 바운드 계산. **값 복사** → 이미터 Fixed Bounds 필드에 그대로 붙여넣기 |
| SubUV 재생 속도 | Linear 모드 실제 FPS, 원하는 FPS에 맞는 Lifetime, Infinite Loops 재생률 |
| HEX → Linear Color | 컬러피커 HEX를 Linear로 바꾸고 HDR 강도까지. **값 복사** → Linear Color 파라미터에 붙여넣기 |
| Linear → HEX | HDR 값을 색과 강도로 분리 |
| 화면 크기 / 오버드로우 | 스프라이트 화면 px, 평균 / 몰린 영역 오버드로우, 권장 텍스처 크기 |
| Spawn Per Unit | 리본 · 트레일의 초당 스폰, 간격, 동시 파티클 |
| 단위 변환 | km/h ↔ cm/s, 도/초 ↔ 회전수, 프레임 ↔ 초 |

> 컬러피커 HEX를 그대로 Linear Color에 넣으면 색이 떠 보입니다. 꼭 변환해서 넣으세요.

---

## 04 VAT 베이커

![vat](images/vat-baker.png)

Vertex Animation Texture = 매 프레임 정점 위치를 텍스처에 구워서, **스켈레톤 없이 머티리얼(정점 셰이더)만으로** 애니메이션을 재생하는 기법입니다. 군중, 배경 캐릭터, 깃발, 식물, 파괴 연출에 씁니다.

### 굽기

1. 애니메이션이 들어 있는 **GLB**를 놓습니다 (스키닝 · 모프 타깃 · 노드 애니메이션 모두 OK). 처음이면 **데모: 깃발 / 촉수**.
2. **클립**과 구간, **FPS**를 고릅니다. 프레임 수는 자동 계산돼요. 루프 클립이면 "루프"를 켜두세요 (마지막 = 첫 프레임 중복 제거).
3. **텍스처**
   - 저장 방식: **오프셋**(기본, rest 포즈 기준 이동량) / 절대 위치
   - 비트 깊이: **16bit PNG** 권장. 8bit는 출렁임이 보일 수 있어요 (정보 패널의 "최대 양자화 오차" 확인).
   - 최대 가로: 정점 수가 이보다 많으면 한 프레임을 여러 행으로 나눠 담습니다.
4. **좌표계**: Unreal이면 기본 프리셋 그대로. (메시는 glTF로 내보내고 텍스처 값만 엔진 좌표로 바꿉니다.)
5. **VAT 굽기** → 왼쪽(원본)과 오른쪽(구운 텍스처를 디코딩한 결과)이 같은 포즈로 움직이면 성공.
6. **전체 ZIP**: Position PNG, Normal PNG, VAT UV 메시 GLB, 정보 JSON, Unreal 설정 텍스트.

### Unreal에 연결

1. **텍스처 임포트**: sRGB 끔 · Filter **Nearest** · Mip Gen **NoMipmaps** · Never Stream · Compression **HDR (RGBA16F)** (8bit면 VectorDisplacementmap)
2. **메시 임포트** (GLB): **Generate Lightmap UVs 끔** (켜두면 VAT UV1을 덮어씀) · **Use Full Precision UVs 켬**
3. **머티리얼**: Custom 노드를 하나 만들고, 도구 하단의 HLSL을 그대로 붙여넣기
   - 입력: `PosTex`(Texture Object), `UV`(TexCoord **index 1**), `Time`
   - 출력 → **TransformVector (Local → World)** → **World Position Offset**
   - 노멀도 쓰려면 같은 노드를 하나 더 만들어 `NrmTex`와 NORMAL 버전 줄로 바꿉니다.

> ⚠ Unreal 축 프리셋(X = −Z, Y = X, Z = Y, ×100 cm)은 UE glTF 임포터 변환을 기준으로 잡은 값입니다. 처음 한 번은 엔진에서 방향을 확인하고, 틀리면 "사용자 지정"에서 축 부호를 바꿔 다시 구우세요.

### JGAi MotionAI와 함께

MotionAI가 만든 `<이름>_preview.glb`를 그대로 넣으면 됩니다. 영상 한 개 → 애니메이션 → VAT → Niagara 메시 파티클로 군중을 깔 수 있어요.

---

## 05 채널 패커

![pack](images/channel-packer.png)

### 합치기

1. **프리셋**을 고릅니다.

| 프리셋 | R | G | B | A |
|---|---|---|---|---|
| Unreal ORM | AO | Roughness | Metallic | — |
| MRA | Metallic | Roughness | AO | — |
| Unity HDRP MaskMap | Metallic | AO | Detail Mask | Smoothness |
| Unity URP Metallic | Metallic | — | — | Smoothness |

2. 각 채널 칸에 그레이스케일 맵을 놓습니다. 비워두면 **상수값** 슬라이더 값이 들어가요.
3. 컬러 이미지라면 **소스 채널**(밝기 / R / G / B / A)을 고릅니다.
4. Unity Smoothness처럼 Roughness를 뒤집어야 하는 칸은 프리셋이 **반전**을 미리 켜둡니다.
5. 결과 미리보기에서 R / G / B / A를 하나씩 확인하고 **PNG 저장**.

입력 크기가 다르면 출력 크기에 맞춰 리샘플됩니다. 파일명은 입력 이름에서 자동으로 만들어져요 (`T_Rock_AO.png` → `T_Rock_ORM`).

### 분리

상단 **분리** 탭에 패킹된 텍스처를 놓으면 채널별 미리보기와 min / max가 나오고, **채널별 PNG ZIP**으로 저장됩니다.

---

## FAQ

**인터넷이 없어도 되나요?**
네. 저장소를 받아서 `python -m http.server`로 열면 완전히 오프라인으로 동작합니다.

**파일이 어디로 가나요?**
아무 데도 가지 않습니다. 모든 처리는 브라우저 메모리 안에서 끝나요.

**상업 프로젝트에 써도 되나요?**
네, MIT 라이선스입니다. 결과물(텍스처 · 메시)에도 제약이 없습니다.

**VAT 베이커가 안 열려요.**
`file://`로 열면 ES 모듈이 막힙니다. 웹 주소(GitHub Pages)로 열거나 로컬 서버로 여세요.

**.gltf 파일이 안 들어가요.**
외부 `.bin` / 텍스처를 참조하는 `.gltf`는 한 파일로 못 읽습니다. Blender 등에서 **GLB**로 내보내 주세요.
