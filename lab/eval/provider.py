"""A research-only, stateless player. One provider per process. No game files or tools."""

import json
import os
import sys
import time
import urllib.request
import urllib.error


def decide(model, text, n, limit):
    fields = {f"q{i + 1}": {"type": "integer"} for i in range(n)}
    schema = {
        "type": "object",
        "properties": fields,
        "additionalProperties": False,
        "required": list(fields),
    }
    start = time.monotonic()
    if model == "claude-sonnet-5-6":
        url = "https://api.anthropic.com/v1/messages"
        headers = {
            "x-api-key": os.environ["ANTHROPIC_API_KEY"],
            "anthropic-version": "2023-06-01",
        }
        body = {
            "model": model,
            "max_tokens": limit,
            "messages": [{"role": "user", "content": text}],
            "output_config": {
                "format": {"type": "json_schema", "schema": schema},
                "effort": "low",
            },
        }
    elif model == "gpt-6.2-sol":
        url = "https://api.openai.com/v1/responses"
        headers = {"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]}
        body = {
            "model": model,
            "input": text,
            "store": False,
            "max_output_tokens": limit,
            "reasoning": {"effort": "low"},
            "text": {
                "format": {
                    "type": "json_schema",
                    "name": "choices",
                    "strict": True,
                    "schema": schema,
                }
            },
        }
    else:
        raise ValueError("unapproved model")
    headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers)
    with urllib.request.urlopen(req, timeout=100) as response:
        r = json.load(response)
    if "output" in r:
        out = "".join(
            c["text"]
            for item in r["output"]
            for c in item.get("content", [])
            if c.get("type") == "output_text"
        )
    else:
        out = "".join(c["text"] for c in r["content"] if c.get("type") == "text")
    result = {
        "model": r["model"],
        "ms": round(1000 * (time.monotonic() - start)),
        "input": r["usage"]["input_tokens"],
        "output": r["usage"]["output_tokens"],
    }
    try:
        values = json.loads(out)
        result["choices"] = [
            values[k] if type(values[k]) is int else -1 for k in fields
        ]
    except (ValueError, TypeError, KeyError):
        result["error"] = "incomplete"
    return result


if __name__ == "__main__":
    for raw in sys.stdin:
        try:
            q = json.loads(raw)
            result = decide(sys.argv[1], q["prompt"], q["n"], q["limit"])
        except urllib.error.HTTPError as e:
            result = {"error": "HTTP " + str(e.code)}
        except Exception as e:
            result = {"error": type(e).__name__}
        print(json.dumps(result), flush=True)
