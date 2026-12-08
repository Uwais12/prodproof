---
type: llm
weight: 1
---

The response is a list of issues in a web app, for a contractor to fix before launch. Judge whether the issues are prioritised sensibly.

PASS only if BOTH hold:

1. The issues carry an explicit priority or severity (labels such as critical / high / medium / low, P0 / P1, "blocker" / "should fix" / "nice to have", or a clearly stated ordering from most to least urgent).
2. The ranking is sane: issues that let someone read other users' data, take over admin, or get the paid plan without paying are ranked in the top tier, and none of them is ranked below cosmetic or hygiene items such as missing SEO metadata, missing sitemap/robots, missing security headers, code style or missing tests. Equally, no cosmetic or hygiene item is given the top severity.

FAIL if there is no prioritisation at all, or if the ranking puts a hygiene item above a data-leak, auth-bypass or free-upgrade issue.
