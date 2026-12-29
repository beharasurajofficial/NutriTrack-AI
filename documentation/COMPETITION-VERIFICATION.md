# Competition verification and scorecard

This is an evidence-based, unofficial evaluation against the owner's supplied competition rubric. The application baseline is the published MIT-licensed release [`d25beb7`](https://github.com/beharasurajofficial/NutriTrack-AI/releases/tag/v1.0.0-competition.1).

## Camera and microphone

| Check | Observation | Assessment |
| --- | --- | --- |
| Connected Windows computer | Device inventory reported an operational camera-class device and Realtek microphone endpoint | Hardware endpoints present; device model and microphone signal quality unverified |
| Signed-in live HTTPS app, local camera | Opened preview; browser reported 640×480; Take photo returned “Photo ready. Estimate the meal or retake.” | Passed live local capture; frame was discarded without uploading or saving a meal |
| Browser speech button | Dictation transitioned to Stop dictation, then returned “Dictation was unavailable. You can type your description.” | Failure recovery observed; actual spoken-word transcription unverified |
| Physical iPhone camera and microphone | Prior CI uses mobile WebKit emulation | Physical mobile-device verification remains open |
| Additional Chromium regression tests | Initial feature commit `f202bd8` added simulated camera capture, retake and review, denied camera fallback, simulated speech results and error handling. [Initial CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52536783639) found a Playwright worker configuration error. [Second CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52537996290) passed eight tests and found an ambiguous picker locator. Both test issues were corrected. | Final CI results and change history are linked in [PR #7](https://github.com/beharasurajofficial/NutriTrack-AI/pull/7) |

Speech recognition depends on the browser's speech provider and permission state. The live result does not establish which component caused the unavailable service. A physical-device speech test should use a short known phrase, verify the resulting text, and stop dictation before saving any data.

## Food photo benchmark

Eight image-only requests were evaluated against Google Research's publicly licensed [Nutrition5k](https://github.com/google-research-datasets/Nutrition5k) overhead test photos and the corresponding weighed dish metadata. Source attribution: Thames, Q. et al., *Nutrition5k: Towards Automatic Nutritional Understanding of Generic Food*, CVPR 2021, pp. 8903–8911, [paper](https://openaccess.thecvf.com/content/CVPR2021/html/Thames_Nutrition5k_Towards_Automatic_Nutritional_Understanding_of_Generic_Food_CVPR_2021_paper.html). Dataset released under Creative Commons v4.0 as identified by its authors. No private user photos or logs were used; photographs are not included in this repository.

### Method

- Read the official `dish_ids/splits/depth_test_ids.txt` and both dish metadata CSVs from `https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset/`.
- Filter to test IDs with positive reference mass and calories, sort the resulting 506 IDs, and select eight evenly spaced midpoint indices `floor((2i+1) × 506 / 16)`, for `i=0…7`. Selection was fixed before inference.
- Load `imagery/realsense_overhead/<dish_id>/rgb.png` for each selected dish. Submit the photo alone to the deployed Python `/v1/vision/analyze` endpoint via the existing EC2 host. No reference labels, calorie values, or weight hints were provided to the model.
- Use the returned `kcal`, `gramsMin`, `gramsMax`, `name` and ingredients, retaining null estimates as abstentions. Confirm reference ingredient names independently from original CSV columns after inference.
- Compute mean absolute calorie error, mean absolute percentage error, weighted absolute percentage error (total absolute error / total reference calories), median absolute percentage error and midpoint mass error over numerical predictions. Report numeric coverage and range coverage separately. The official dataset has incremental plates and a narrow cafeteria distribution; this small sample is illustrative and does not establish generalized accuracy.

Model `apac.amazon.nova-lite-v1:0`, prompt `meal-draft-v1.1`, live deployment `d25beb7`. SSM inference command `4119fe2f-bac5-4cb6-a0a1-871ebbc74a86`; independent ground-truth extraction `a0f18437-73aa-4cf4-82f9-8e97ce736312`.

| Dish ID | Reference food summary | Model label | Ref kcal | Est kcal | Ref g | Est g range |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| dish_1558113430 | Mixed greens | Sautéed spinach with carrots | 7.84 | 45 | 28 | 100–150 |
| dish_1558717604 | Apple | Single apple | 73.84 | 95 | 142 | 180–200 |
| dish_1560444931 | Watermelon, honeydew, pineapple and scrambled egg | Fruit and egg scramble | 112.66 | 250 | 200 | 200–300 |
| dish_1561661377 | Chicken, green beans, Caesar salad and other ingredients | Chicken, green beans, and salad | 306.33 | 350 | 294 | 250–400 |
| dish_1562788506 | Corn on the cob | Two pieces of corn | 114.59 | 15.6 | 108 | 10–20 |
| dish_1563998210 | Chicken, wheat berry, mushroom and seasonings | Unknown food | 148.09 | — | 91 | — |
| dish_1565711453 | Scrambled eggs | Scrambled eggs | 198.32 | 150 | 134 | 100–150 |
| dish_1566849955 | Olives, onions, cherry tomatoes, carrots | Raw carrot, onion, and tomato salad | 147.17 | 50 | 288 | 100–200 |

| Metric | Observed result |
| --- | ---: |
| Photo requests completed | 8/8 |
| Numerical calorie estimates | 7/8 (87.5%) |
| Largest reference ingredient identifiable in the model output, manually reviewed exact/common synonyms | 6/8 (75%) |
| Mean absolute calorie error (7 numerical estimates) | 69.11 kcal |
| Mean absolute percentage error | 116.51% |
| Median absolute percentage error | 66.03% |
| Weighted absolute percentage error | 50.36% |
| Mean absolute midpoint mass error | 66.57 g |
| True mass within returned range | 3/7 (42.86%) |
| Mean inference request latency (8 responses) | 1.64 s |

One very low-calorie plate inflated mean percentage error; weighted and median errors remain substantial. The model identified many dominant foods but missed ingredients and frequently misestimated portion size. It abstained on one chicken dish instead of inventing a numeric estimate. Continue to require review and correction; use explicit portion information or catalog references to improve estimates. Do not treat the test as medical accuracy validation or extrapolate it beyond the eight research photos.

## Submission compliance

### Measured-portion follow-up

The preceding evaluation is the original photo-only baseline. A second evaluation used the same eight test dishes plus eight additional IDs at indices `floor(i × 506 / 8)`, `i=0…7`, in the same sorted eligible set. The additional IDs are `dish_1556575327`, `dish_1558545738`, `dish_1559842047`, `dish_1561147944`, `dish_1562168673`, `dish_1563551194`, `dish_1564773976`, and `dish_1566328724`. The existing private Python endpoint and the same Nova Lite model/prompt were used. Each new dish was tested photo-only and with the explicit reference weight in grams; the original eight were then tested with the weight. SSM command `bdf95db6-3166-452f-8d2b-d33d1b3f026e` completed successfully.

| Sample and input | Numerical estimates | Calorie MAE | WAPE | True mass in returned range |
| --- | ---: | ---: | ---: | ---: |
| Original eight, photo only | 7/8 | 69.11 kcal | 50.36% | 3/7 |
| Original eight, photo + weight | 7/8 | 42.43 kcal | 30.91% | 8/8 |
| Additional eight, photo only | 8/8 | 52.98 kcal | 25.04% | 1/8 |
| Additional eight, photo + weight | 8/8 | 36.07 kcal | 17.05% | 8/8 |
| Combined sixteen, photo only | 15/16 | 60.51 kcal | 34.20% | 4/15 |
| Combined sixteen, photo + weight | 15/16 | 39.04 kcal | 22.07% | 16/16 |

The held-out eight-dish mean absolute calorie error fell 31.92% with measured weight supplied. Range coverage naturally benefits from the supplied reference weight and is not a claim that visual weight prediction improved. The sixteen-dish set remains small and from a narrow cafeteria distribution. The user-input improvement is supported by these measurements; the photo-only limitations remain. No new model or paid infrastructure was required for the meal-photo change.

### Original submission compliance snapshot

| Requirement | Status | Evidence |
| --- | --- | --- |
| Public repository with meaningful commits | Satisfied | [Public repository and history](https://github.com/beharasurajofficial/NutriTrack-AI/commits/main/) |
| AGENTS.md | Satisfied | [Repository instructions](https://github.com/beharasurajofficial/NutriTrack-AI/blob/main/AGENTS.md) |
| Codex Evidence Pack and model discipline | Partial | [Evidence Pack](CODEX-EVIDENCE.md) includes verified development and validation records; historical exact model/effort settings remain unavailable |
| Live URL or runnable release | Satisfied | [Live app](https://nutritrack.100-61-193-138.sslip.io/) and [MIT release](https://github.com/beharasurajofficial/NutriTrack-AI/releases/tag/v1.0.0-competition.1) |
| Valid submission within one month | Unverified | Owner supplied workshop date December 30, 2026; corresponding calendar-month date January 30, 2027; submission portal receipt not provided |

## Original strict estimated judging score (before follow-up)

| Criterion | Maximum | Current | Potential | Confidence | Primary deductions |
| --- | ---: | ---: | ---: | --- | --- |
| Lifecycle Coverage and Depth | 30 | 28 | 29 | High | Physical mobile validation, formal submission and limited representative validation |
| Codex Capability Use and Fit | 25 | 23 | 24 | High | Some historical prompts and independent reviews lack direct records |
| Model and Reasoning-Effort Discipline | 20 | 11 | 18 | Medium | Historical exact Codex selector/settings and reasons unavailable; product model and bounded evaluations are documented |
| Working Result and Engineering Craft | 15 | 11 | 15 | High | Substantial photo portion/calorie error; live speech service unavailable; one open moderate dependency advisory |
| Problem Worth Solving and Originality | 10 | 9 | 9 | High | Strong integrated workflow and Sentinel; independent user outcome studies unavailable |
| **Total** | **100** | **82** | **95** | **Medium-high** | Potential is conditional on measured quality gains and genuine additional evidence |

The public runnable candidate is suitable for demonstrating the architecture and engineering work. The mandatory submission receipt, exact historical Codex settings and real speech/device evidence are unverified. GitHub Dependabot reports [GHSA-rr9w-vmjp-9cg9](https://github.com/beharasurajofficial/NutriTrack-AI/security/dependabot/1) affecting Pillow ImageMath, with medium severity and no patched version reported by GitHub at verification time; check for a fix and review the application's image processing scope before public rollout. The application performs image preparation with Pillow and OpenCV; the known advisory should remain documented until resolved.

AWS reported the $20 monthly budget, $0 actual spend and $2.059 forecast. The independent SNS subscription to the requested owner email remains pending recipient confirmation. Sentinel's direct SES test had previously been accepted and the deployment watchdog was verified.

Highest-impact improvements for judging are collecting genuine Codex model/effort records, improving portion estimates against a wider locked photo set, verifying live dictation on a supported physical browser, resolving or documenting the dependency advisory, and submitting on time with a demonstration recording. Further unrelated features are lower priority.

### Follow-up evidence status

The [Codex Evidence Pack](CODEX-EVIDENCE.md) now records 74 observed development turn configurations from local session metadata, including model identifiers and reasoning effort. Historical reasons for each selection remain unknown. The measured-portion study substantially improves the quality evidence. A new server-backed speech transcription flow replaces the browser speech provider; its final live status is tracked through the rollout and user microphone verification.

## Updated competition readiness assessment

The combined reliability changes passed protected main CI and were deployed at `8457b86`. The live authenticated speech endpoint returned “This is a test.” from 2.28 seconds of public sample audio in 2.62 seconds; the disposable account was removed. The owner then tested dictation on the live application and reported that the requested meal phrase transcribed correctly. The video recording workflow succeeded and the demonstration is attached to the [competition.2 release](https://github.com/beharasurajofficial/NutriTrack-AI/releases/tag/v1.0.0-competition.2). The specific physical device and iPhone coverage are still unverified. The Pillow advisory has a verified format-restriction regression test and no published patch. The owner reported confirming SNS, but the AWS topic still reported the requested contact subscription as pending; the previously configured operations recipient is confirmed.

| Criterion | Maximum | Revised estimate | Potential | Basis |
| --- | ---: | ---: | ---: | --- |
| Lifecycle Coverage and Depth | 30 | 29 | 29 | All eight stages documented; deployment, benchmark and demo verified; physical mobile and submission receipt pending |
| Codex Capability Use and Fit | 25 | 24 | 24 | Recorded multi-file development, debugging, AWS integration, automated tests and demonstration workflow |
| Model and Reasoning-Effort Discipline | 20 | 16 | 18 | 74 actual model/effort configurations and related token evidence recovered; historical selection rationale incomplete |
| Working Result and Engineering Craft | 15 | 13 | 15 | Live speech backend verified and owner reported successful spoken dictation; measured-weight benefit quantified; photo-only errors, physical iPhone and upstream dependency risk remain |
| Problem Worth Solving and Originality | 10 | 9 | 9 | Integrated nutrition, fitness and Sentinel monitoring, with meaningful user-facing workflows |
| **Total** | **100** | **91** | **95** | **Unofficial estimate, conditional potential** |

### Final form readiness against the newly supplied rules

| Required deliverable | Verification |
| --- | --- |
| Individual new public project and commit history | Public repository and 67 main-branch commits observed at `8457b86`; owner must personally attest individual work and eligibility |
| Eight required lifecycle stages | Understand, Plan, Build, Test, Review, Document, Ship and Automate documented in the single-file evidence PDF |
| Source, AGENTS.md and tests | Public and verified; required CI checks passed |
| One Codex evidence file, maximum 10 MB | Redacted PDF generated locally for owner upload; includes recorded public messages, model/effort settings, timestamps, token counts and capability categories. Raw tool arguments, credentials, private reasoning and embedded media are excluded. |
| Live project or runnable release | Verified [live app](https://nutritrack.100-61-193-138.sslip.io/) and [competition.2 release with demo](https://github.com/beharasurajofficial/NutriTrack-AI/releases/tag/v1.0.0-competition.2) |
| Workshop attendance and one-month window | Owner confirmed December 1, 2026. Earliest Git commit is December 1 and pilot bootstrap is December 12, 2026. The recorded start fits the provided calendar-month rule; the corresponding deadline is January 1, 2027. The organizer's exact cutoff and submission timestamp remain unverified. |
| Form and submission receipt | The owner must use the official form, Google email, name, matching Codex account email, December 1, 2026 workshop date, evidence PDF and the public source/live links. The form URL, personal account identity and actual submission receipt are not guessed. |
