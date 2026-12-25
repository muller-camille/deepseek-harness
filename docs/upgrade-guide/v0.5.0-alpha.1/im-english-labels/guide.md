---
kind: upgrade-guide
description: "The IM packages write their labels, placeholders, and settings descriptions in English, and `RenderReport.summary()` no longer takes a locale."
---

# Read English IM labels and call `RenderReport.summary()` without a locale

## Change

The IM packages `@deepseek-ai/cordis-plugin-im-core`, `@deepseek-ai/satori-element`, and the Lark, QQ, and Telegram adapters produce no Chinese text. Chat recipients see English fallback text, such as `@all`, `@here`, `[Image: alt]`, `[Forwarded messages]`, and `[Select: A / B]`, and QQ keyboard buttons carry the tip `<label> (this QQ version does not support this button)`. Inbound messages that carry no readable text of their own decode to English placeholders, which reach the model and stored IM history: `[Sticker]`, `[Recalled message]`, `[Card message]`, `[Empty message]`, `[Reply to <sender>: …]`, and `[Forwarded messages #id]`, among others. The adapter settings forms describe every option in English. Text the platform supplies, such as the title of a QQ merged forward, is unchanged.

`RenderReport.summary()` from `@deepseek-ai/cordis-plugin-im-core` takes no parameter and returns the English summary, such as `degraded: table; buttons are not clickable`. Before this release it accepted `'zh' | 'en'` and returned Chinese by default. The `im_send` and `im_reply` tool results already used the English summary and are unchanged.

## Migration

1. Replace `report.summary('en')` and `report.summary('zh')` with `report.summary()`; TypeScript rejects the argument.
2. Update scripts, prompts, filters, and tests that match the Chinese labels, such as `[合并转发]`, `[图片]`, `@所有人`, `[表情]`, or `已降级`, to the English text. The `I20` entry of [the IM modification log](../../../../vendor/im/README.md) lists every label.
3. Confirm that your plugin type-checks against the new `@deepseek-ai/cordis-plugin-im-core` and that `report.summary()` of a degraded render returns English text such as `degraded: table`.
