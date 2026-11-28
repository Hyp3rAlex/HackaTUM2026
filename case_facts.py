from typing import Literal, Optional

CaseTopic = Literal["symptoms", "prior_episodes"]


def lookup_case_facts(
    case_id: Optional[str], topics: list[CaseTopic]
) -> list[dict[str, str]]:
    """Placeholder for a backend that returns topic and fact records."""
    return []
