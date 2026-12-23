# AI Receptionist — inbound voice and operational activity

The manager Command Center has an AI Receptionist module. It shows scoped inbound events and configuration, without exposing phone numbers, speech transcripts, credentials, or recordings. A transfer request is not proof the human answered.

## Enable on an authorized HTTPS deployment

The local UI can be used without Twilio, but a real phone connection needs an authorized Twilio account and number, public HTTPS ingress, configured PostgreSQL/Redis and a persistent Nexus encryption key. Follow the existing deployment/operations guide; do not expose a development database or disable MFA. Set these server-side configuration values using your secret manager:

- NEXUS_DELIVERY=live
- TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE (your own assigned E.164 number)
- VOICE_OFFICE (the exact authorized organization ID)
- VOICE_PUBLIC_RECEPTIONIST=1 (explicit opt-in, public catalog only; private organizations remain code-gated)
- VOICE_LANGUAGE=en-US (also fr-FR or es-US)
- VOICE_TRANSFER (optional authorized E.164 destination)

In Twilio, configure the number's incoming voice webhook as HTTPS POST to your deployment origin plus /hooks/twilio/voice. Use the identical public origin for signature validation. See https://www.twilio.com/docs/voice/twiml/gather.

Public FAQ recognition is intentionally deterministic from the current approved catalog, with no private retrieval or invented prices/hours. Unknown/private requests require a portal code; callers can request a human. Paired private turns use the existing assistant with a bounded provider fetch deadline and no long-term personal memory. Speech recognition/TTS for telephone calls is handled by Twilio; local Whisper is for file ingestion. The existing verified, consented outbound notification path remains intact; outbound open-ended conversations are not added here.

This is a turn-based inbound receptionist, not full-duplex speech or a guarantee of uptime. One assigned organization/number per current deployment. Metadata is append-only; production retention and recording policies need operator review. No live phone call or spending is performed by this update. Configure and test from an authorized number before claiming availability.
