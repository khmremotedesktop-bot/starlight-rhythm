# 별빛 리듬 STARLIGHT RHYTHM

갤럭시탭에 맞춘 4키 리듬 게임이에요. 우주 테마이고, 리듬 하이브와 피아노 타일에서 아이디어를 가져왔어요.

## 바로 하기
https://khmremotedesktop-bot.github.io/starlight-rhythm/

갤럭시탭 크롬에서 열고 메뉴 → "홈 화면에 추가"를 하면 앱처럼 전체 화면으로 열려요. `main`에 올리면 GitHub Actions가 자동으로 배포해요.

## 플레이 방법
- **터치**: 화면을 세로로 4칸으로 나눠서, 노트가 내려오는 줄을 아무 곳이나 누르면 돼요 (피아노 타일처럼).
- **키보드**: `D` `F` `J` `K` · 일시정지 `Esc`
- **노트 종류**: 짧게 누르기 · 길게 누르기 (롱노트) · 동시에 누르기 (금색 노트, 선으로 이어져 있어요)
- **목숨**: 별 10개. 10번 놓치면 게임이 끝나요.
- **GALAXY TIME**: 잘 맞히면 왼쪽 STAR 게이지가 차요. 가득 차면 은하수가 지나가면서 별똥별이 쏟아지고, 15초 동안 **점수가 2배**가 돼요. 별비가 쏟아지고, 마디마다 별 불꽃이 터지고, 노트를 맞히면 별이 위로 솟구쳐요.
- **숏 / 롱**: 숏은 곡 앞부분 1분 20초쯤(한 구절이 끝나는 곳에서 소리를 줄이며 끝나요), 롱은 3분 가까운 전체 곡이에요. 기록은 따로 저장돼요.
- **난이도**: 곡마다 쉬움 · 보통 · 어려움
- **배경**: 곡 선택 화면의 `🌌 배경`에서 우주 배경 5개 중 하나를 고를 수 있어요.
- **설정**: 노트 속도, 판정 싱크(블루투스 이어폰을 쓸 때는 `박자 맞춰서 자동 싱크`를 써 보세요), 노트 화면 위치(눈으로 보는 위치와 소리를 맞추기), 배경 밝기, 타격음, 가벼운 그래픽

## 판정
| 판정 | 범위 | 점수 |
|---|---|---|
| PERFECT | ±70ms | 1000 |
| GREAT | ±115ms | 700 |
| GOOD | ±155ms | 300 |
| MISS | 그 밖 | 0, 목숨 -1 |

콤보가 쌓이면 점수가 최대 1.5배까지 올라가요.

## 채보 만들기
`tools/make_charts.py`가 곡을 분석해서 채보를 자동으로 만들어요 (`librosa` 필요). 박자는 정확한 BPM 격자에 맞추고, 음 높이 흐름을 보고 줄을 정하고, 소리가 길게 이어지는 곳에는 롱노트를, 센 박에는 동시치기를 넣어요.

```
pip install librosa
python3 -I tools/make_charts.py assets/songs
```

곡을 추가하려면 mp3를 `assets/songs/`에 넣고 `SONGS` 목록에 한 줄을 추가한 뒤 다시 실행하면 돼요.

## 사용한 자료 (오픈소스)
- 배경 5종: **Rawdanitsu** — [Space Backgrounds 8](https://opengameart.org/content/space-backgrounds-8), [Another Space Backgrounds](https://opengameart.org/content/another-space-backgrounds-0) (CC0)
- 은하수 띠: **Kenney** — [Space Skyboxes](https://opengameart.org/content/skyboxes-space) (CC0)
- 글꼴: Orbitron, Do Hyeon (SIL Open Font License)
- 효과음: Web Audio로 직접 합성
