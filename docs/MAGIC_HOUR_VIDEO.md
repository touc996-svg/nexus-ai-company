# Magic Hour text-to-video

Creative & Document Studio supports a second optional text-to-video provider. Cloudflare image generation and existing Shotstack jobs are unchanged. Existing records without a provider are treated as Shotstack; no migration is needed.

## Configuration

Set these runtime environment variables **on the NEXUS service** (never commit a credential):

- `MAGIC_HOUR_API_KEY`: Magic Hour Developer Hub credential.
- `NEXUS_MAGIC_HOUR_FREE_ONLY=1`: explicit operator opt-in for a free account, no subscription or auto reload.
- `NEXUS_MAGIC_HOUR_MAX_CREDITS=120`: maximum approved estimate per generation (positive integer, at most 120).
- Optional `NEXUS_MAGIC_HOUR_ASSET_HOST`: exact, independently verified provider CloudFront hostname if the documented CDN differs. Do not trust an arbitrary host solely from an error message.

Free-only means no charged subscription or automatic credit reload; the account balance can contain prepaid purchased credits and the provider may adjust an estimate on completion. It is not an unlimited allowance. Magic Hour's free outputs are restricted to personal non-commercial use absent a qualifying paid arrangement. Check the provider's license before showcasing assets publicly or using them in commercial materials. Cancellation stops NEXUS processing and cannot guarantee cancellation or refund at the vendor.

## Execution

Select AI video → Magic Hour LTX 2.5, enter fictional prompt, confirm synthetic-only consent, then Generate now. The provider receives only the prompt and fixed generation settings (5 seconds, 480p, 16:9, silent). The service checks live account tier, automated reload, balance and estimate before POST, sets an idempotency key, persists the vendor generation ID, polls and validates the asset. Jobs remain workspace-scoped and encrypted. Recovery uses GET only (up to three attempts); if a generation ID was not received, do not assume a vendor refund. Local job cancellation does not cancel remote rendering.

The provider's estimate and charged credit count are validated; three Magic Hour submissions per rolling day per workspace are admitted. The separately enforced Shotstack quota still applies. No automatic cross-provider retries.

Tests: `node --import tsx --test tests/magic-hour-video.test.ts tests/creative-studio.test.ts`. Provider unit tests use mocked HTTP, not a real account. The database test uses an in-memory store and the existing suite includes real FFmpeg normalization. Live provider generation, CDN hostname, availability and account licensing require validation against the actual service.

References:
- https://docs.magichour.ai/api-reference/account/get-account-details
- https://docs.magichour.ai/api-reference/video-projects/estimate-video-credits
- https://docs.magichour.ai/api-reference/video-projects/text-to-video
- https://docs.magichour.ai/api-reference/video-projects/get-video-details
- https://magichour.ai/pricing
