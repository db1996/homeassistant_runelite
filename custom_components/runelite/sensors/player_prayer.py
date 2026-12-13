from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.restore_state import RestoreEntity
import logging
from ..helpers import sanitize
from custom_components.runelite.const import DOMAIN
from homeassistant.helpers.entity import DeviceInfo

_LOGGER = logging.getLogger(__name__)

class PlayerPrayer(SensorEntity, RestoreEntity):
    """Sensor for a single OSRS player's prayer."""
    def __init__(self, username: str, max_prayer: int):
        self._username = username
        self._current_prayer = max_prayer
        self._max_prayer = max_prayer
        self._attr_unique_id = sanitize(f"runelite_{username}_prayer")
        self._attr_name = "Prayer"
        self._attr_has_entity_name = True
        self._attr_unit_of_measurement = "Pts"
        self._attr_state_class = "total"

    @property
    def state(self):
        return self._current_prayer
    
    @property
    def extra_state_attributes(self):
        return {
            "current_prayer": self._current_prayer,
            "max_prayer": self._max_prayer,
        }
    
    @property
    def device_info(self) -> DeviceInfo:
        return DeviceInfo(
            identifiers={(DOMAIN, sanitize(self._username))},
            name=f"RuneLite ({self._username})",
            manufacturer="RuneLite",
            model="Old School RuneScape",
            entry_type=None,  # Could be "service" or "gateway", but None is fine for a player
        )
    
    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last_state = await self.async_get_last_state()
        if last_state:
            self._current_prayer = last_state.attributes.get("current_prayer")
            self._max_prayer = last_state.attributes.get("max_prayer", self._max_prayer)

    async def async_update(self) -> None:
        pass

    async def update_data(self, data: dict) -> None:
        self._current_prayer = data.get("current_prayer", self._current_prayer)
        self._max_prayer = data.get("max_prayer", self._max_prayer)
        self.async_schedule_update_ha_state()
