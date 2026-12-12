"""Shared base for the account-progress sensors (quests, diaries, combat achievements, collection log).

These sensors hold data that the RuneLite plugin reads from the game and sends in one go.
Their data is kept across restarts through Home Assistant's extra restore data, so it
survives even the attributes that are left out of the recorder.
"""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.restore_state import ExtraStoredData, RestoreEntity, RestoredExtraData

from ..const import DOMAIN
from ..helpers import sanitize


class AccountDataSensor(SensorEntity, RestoreEntity):
    """A sensor whose whole state lives in self._data and is restored on startup."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, username: str, key: str, name: str, icon: str) -> None:
        super().__init__()
        self._username = username
        self._attr_unique_id = sanitize(f"runelite_{username}_{key}")
        self._attr_name = name
        self._attr_icon = icon
        self._data: dict[str, Any] = self.default_data()

    # Subclasses override these three.
    def default_data(self) -> dict[str, Any]:
        return {}

    def compute_state(self):
        return None

    def merge(self, incoming: dict[str, Any]) -> None:
        """Merge data sent by the plugin into self._data."""
        self._data.update(incoming)

    @property
    def native_value(self):
        return self.compute_state()

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return self._data

    @property
    def device_info(self) -> DeviceInfo:
        return DeviceInfo(
            identifiers={(DOMAIN, sanitize(self._username))},
            name=f"RuneLite ({self._username})",
            manufacturer="RuneLite",
            model="Old School RuneScape",
            entry_type=None,
        )

    @property
    def extra_restore_state_data(self) -> ExtraStoredData:
        return RestoredExtraData(self._data)

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        extra = await self.async_get_last_extra_data()
        if extra is not None:
            restored = extra.as_dict()
            if restored:
                data = self.default_data()
                data.update(restored)
                self._data = data

    async def update_data(self, data: dict[str, Any]) -> None:
        self.merge(data)
        self.async_write_ha_state()
