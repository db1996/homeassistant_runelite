"""Account progress sensors: quests, achievement diaries, combat achievements and the collection log.

The RuneLite plugin reads all of this from the game and sends it through the
runelite.set_* services. Lists of items, quests and tasks can be large, so they are
kept out of the recorder (they are still on the entity and restored on restart).
"""

from __future__ import annotations

from typing import Any

from homeassistant.util import dt as dt_util

from ..const import (
    COLLECTION_LOG_TABS,
    COMBAT_ACHIEVEMENT_TIERS,
    DIARY_AREAS,
    DIARY_TIERS,
)
from ..helpers import sanitize
from .account_base import AccountDataSensor


def _now() -> str:
    return dt_util.utcnow().isoformat()


class QuestsSensor(AccountDataSensor):
    """Quest list: state is the quest point total."""

    _unrecorded_attributes = frozenset({"quests"})

    def __init__(self, username: str) -> None:
        super().__init__(username, "quests", "Quests", "mdi:script-text-outline")

    def default_data(self) -> dict[str, Any]:
        return {
            "quest_points": None,
            "quest_points_total": None,
            "completed": 0,
            "in_progress": 0,
            "not_started": 0,
            "total": 0,
            "quests": [],
            "last_synced": None,
        }

    def compute_state(self):
        return self._data.get("quest_points")

    def merge(self, incoming: dict[str, Any]) -> None:
        for key in ("quest_points", "quest_points_total"):
            if incoming.get(key) is not None:
                self._data[key] = incoming[key]
        if "quests" in incoming:
            if incoming.get("replace", True):
                quests = {}
            else:
                quests = {q["name"]: q for q in self._data.get("quests", [])}
            for q in incoming["quests"]:
                quests[q["name"]] = {**quests.get(q["name"], {}), **q}
            ordered = list(quests.values())
            self._data["quests"] = ordered
            self._data["completed"] = sum(1 for q in ordered if q.get("state") == "FINISHED")
            self._data["in_progress"] = sum(1 for q in ordered if q.get("state") == "IN_PROGRESS")
            self._data["not_started"] = sum(1 for q in ordered if q.get("state") == "NOT_STARTED")
            self._data["total"] = len(ordered)
        self._data["last_synced"] = _now()


class AchievementDiariesSensor(AccountDataSensor):
    """Achievement diaries: state is the number of completed tiers (out of 48)."""

    _unrecorded_attributes = frozenset({"diaries"})

    def __init__(self, username: str) -> None:
        super().__init__(username, "achievement_diaries", "Achievement diaries", "mdi:notebook-check-outline")

    def default_data(self) -> dict[str, Any]:
        return {
            "completed_tiers": 0,
            "total_tiers": len(DIARY_AREAS) * len(DIARY_TIERS),
            "diaries": {
                area: {tier: {"complete": False, "tasks_completed": None, "tasks_total": None} for tier in DIARY_TIERS}
                for area in DIARY_AREAS
            },
            "last_synced": None,
        }

    def compute_state(self):
        return self._data.get("completed_tiers")

    def merge(self, incoming: dict[str, Any]) -> None:
        diaries = self._data.setdefault("diaries", {})
        for d in incoming.get("diaries", []):
            area_data = diaries.setdefault(d["area"], {})
            tier = d["tier"].lower()
            entry = area_data.setdefault(tier, {"complete": False, "tasks_completed": None, "tasks_total": None})
            for key in ("complete", "tasks_completed", "tasks_total"):
                if d.get(key) is not None:
                    entry[key] = d[key]
        self._data["completed_tiers"] = sum(
            1 for area in diaries.values() for t in area.values() if t.get("complete")
        )
        self._data["total_tiers"] = sum(len(area) for area in diaries.values())
        self._data["last_synced"] = _now()


class CombatAchievementsSensor(AccountDataSensor):
    """Combat achievements: state is the point total."""

    _unrecorded_attributes = frozenset({"completed_tasks"})

    def __init__(self, username: str) -> None:
        super().__init__(username, "combat_achievements", "Combat achievements", "mdi:sword-cross")

    def default_data(self) -> dict[str, Any]:
        return {
            "points": None,
            "current_tier": None,
            "next_tier": None,
            "points_to_next_tier": None,
            "tasks_completed": 0,
            "tasks_total": 0,
            "tiers": {
                tier: {"completed": None, "total": None, "points_required": None}
                for tier in COMBAT_ACHIEVEMENT_TIERS
            },
            "completed_tasks": [],
            "last_synced": None,
        }

    def compute_state(self):
        return self._data.get("points")

    def merge(self, incoming: dict[str, Any]) -> None:
        if incoming.get("points") is not None:
            self._data["points"] = incoming["points"]
        tiers = self._data.setdefault("tiers", {})
        for t in incoming.get("tiers", []):
            entry = tiers.setdefault(t["tier"].lower(), {"completed": None, "total": None, "points_required": None})
            for key in ("completed", "total", "points_required"):
                if t.get(key) is not None:
                    entry[key] = t[key]
        if "completed_tasks" in incoming:
            self._data["completed_tasks"] = list(incoming["completed_tasks"])

        self._data["tasks_completed"] = sum(t.get("completed") or 0 for t in tiers.values())
        self._data["tasks_total"] = sum(t.get("total") or 0 for t in tiers.values())

        # Work out the reward tier from the point thresholds, lowest first.
        points = self._data.get("points")
        current = next_tier = to_next = None
        if points is not None:
            for name in COMBAT_ACHIEVEMENT_TIERS:
                required = tiers.get(name, {}).get("points_required")
                if required is None:
                    continue
                if points >= required:
                    current = name
                elif next_tier is None:
                    next_tier = name
                    to_next = required - points
        self._data["current_tier"] = current
        self._data["next_tier"] = next_tier
        self._data["points_to_next_tier"] = to_next
        self._data["last_synced"] = _now()


class CollectionLogTabSensor(AccountDataSensor):
    """One collection log tab (Bosses, Raids, ...): state is the items obtained on this tab.

    Pages are merged by name, so the plugin can send one page at a time as you open it in game.
    """

    _unrecorded_attributes = frozenset({"pages"})

    def __init__(self, username: str, tab: str) -> None:
        self._tab = tab
        super().__init__(username, f"collection_log_{sanitize(tab)}", f"Collection log {tab}", "mdi:book-open-page-variant-outline")

    def default_data(self) -> dict[str, Any]:
        return {"tab": self._tab, "obtained": 0, "total": 0, "pages_synced": 0, "pages": {}, "last_synced": None}

    def compute_state(self):
        return self._data.get("obtained")

    def merge(self, incoming: dict[str, Any]) -> None:
        pages = self._data.setdefault("pages", {})
        if incoming.get("replace"):
            pages.clear()
        for p in incoming.get("pages", []):
            page = pages.setdefault(p["name"], {})
            for key in ("obtained", "total", "kill_count", "kill_count_name", "items", "item_ids"):
                if key in p:
                    page[key] = p[key]
            # Derive the counts from the item lists when the plugin leaves them out.
            if "obtained" not in p and "items" in p:
                page["obtained"] = sum(1 for i in p["items"] if (i.get("quantity") or 0) > 0)
            if "total" not in p and "item_ids" in p:
                page["total"] = len(p["item_ids"])
        self._data["obtained"] = sum(p.get("obtained") or 0 for p in pages.values())
        self._data["total"] = sum(p.get("total") or 0 for p in pages.values())
        self._data["pages_synced"] = len(pages)
        self._data["last_synced"] = _now()


class CollectionLogSensor(AccountDataSensor):
    """Collection log overview: state is the number of unique items obtained."""

    def __init__(self, username: str) -> None:
        super().__init__(username, "collection_log", "Collection log", "mdi:book-open-variant")

    def default_data(self) -> dict[str, Any]:
        return {
            "obtained": None,
            "total": None,
            "percent": None,
            "tabs": {tab: {"obtained": 0, "total": 0} for tab in COLLECTION_LOG_TABS},
            "last_synced": None,
        }

    def compute_state(self):
        return self._data.get("obtained")

    def merge(self, incoming: dict[str, Any]) -> None:
        for key in ("obtained", "total"):
            if incoming.get(key) is not None:
                self._data[key] = incoming[key]
        if "tabs" in incoming:
            self._data["tabs"] = {**self._data.get("tabs", {}), **incoming["tabs"]}
        obtained, total = self._data.get("obtained"), self._data.get("total")
        self._data["percent"] = round(obtained / total * 100, 1) if obtained is not None and total else None
        self._data["last_synced"] = _now()
