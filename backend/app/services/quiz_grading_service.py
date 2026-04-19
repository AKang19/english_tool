"""LLM-based grading for quiz answers across the three quiz types.

For corrections, the user's answer is judged for semantic equivalence to the expected
fix. For vocab/phrase translations, accept reasonable paraphrases.
"""
import json
import os

from openai import AsyncOpenAI

client = AsyncOpenAI(api_key=os.getenv("OPENAI_API_KEY"))

SYSTEM_PROMPT = """You grade short language-learning answers. Be strict on meaning, lenient on capitalization, punctuation, articles, and minor wording differences. Always respond in 繁體中文 for the feedback.

Input is a JSON object:
{
  "type": "correction" | "vocab" | "phrase",
  "direction": "en_to_zh" | "zh_to_en" | null,
  "prompt": str,            // what the user saw
  "expected": str,          // the canonical correct answer
  "user_answer": str        // what the user typed
}

Grading rules per type:
- correction: prompt is an English sentence with errors; expected is the correct rewrite. Mark "correct" if the user's answer fixes the same errors and is grammatically valid English (paraphrases OK). Mark "wrong" if errors remain or meaning shifts. Mark "unsure" only if the user's answer is partially correct (some fixes right, some still wrong).
- vocab/phrase, en_to_zh: expected is a Chinese gloss; user typed Chinese. Accept synonyms and paraphrases that capture the core meaning. Mark "wrong" if meaning is different.
- vocab/phrase, zh_to_en: expected is the English term; user typed English. Accept exact match or close synonyms. Mark "wrong" if meaning is different.

Empty user_answer -> always "wrong".

Output JSON exactly:
{
  "result": "correct" | "wrong" | "unsure",
  "feedback": str   // 1-2 sentences in 繁體中文 explaining the judgment; mention what was right or wrong
}

Return ONLY the JSON. No prose, no code fences."""


async def grade_answer(
    item_type: str,
    direction: str | None,
    prompt: str,
    expected: str,
    user_answer: str,
) -> dict:
    if not user_answer.strip():
        return {"result": "wrong", "feedback": "未填寫答案。"}

    payload = {
        "type": item_type,
        "direction": direction,
        "prompt": prompt,
        "expected": expected,
        "user_answer": user_answer,
    }
    response = await client.chat.completions.create(
        model="gpt-5.4",
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
        ],
        temperature=0,
        response_format={"type": "json_object"},
    )
    content = response.choices[0].message.content
    data = json.loads(content)
    result = data.get("result")
    if result not in ("correct", "wrong", "unsure"):
        result = "unsure"
    feedback = (data.get("feedback") or "").strip() or "（LLM 未提供說明）"
    return {"result": result, "feedback": feedback}
