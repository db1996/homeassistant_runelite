"""Services for the RuneLite Farming integration."""

import logging
from custom_components.runelite.sensors.aggression import AgressionSensor
from custom_components.runelite.sensors.player_health import PlayerHealth
from custom_components.runelite.sensors.player_prayer import PlayerPrayer
from custom_components.runelite.sensors.player_run_energy import PlayerRunEnergy
from custom_components.runelite.sensors.player_special_attack import PlayerSpecialAttack
from custom_components.runelite.sensors.player_status import PlayerStatus
from custom_components.runelite.sensors.player_status_effects import PlayerStatusEffects
from custom_components.runelite.sensors.slayer_task import SlayerTaskSensor
from custom_components.runelite.sensors.last_quest import LastQuestSensor
from custom_components.runelite.sensors.current_activity import CurrentActivitySensor
from custom_components.runelite.sensors.miscellania import MiscellaniaCofferSensor, MiscellaniaApprovalSensor
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.config_entries import ConfigEntry
from homeassistant.helpers import config_validation as cv
from .sensor import FarmingPatchTypeSensor, FarmingContractSensor, FarmingTickOffsetSensor, BirdhousesSensor, DailySensor, OsrsActivitySensor, OsrsSkillSensor, CompostBinSensor  # Import your sensor class if needed
from datetime import datetime, timedelta, timezone
from .const import DOMAIN, PATCH_TYPE_DATA, CROP_TYPE_DATA, DAILY_SENSORS  # Import constants
from .patch_calculator import PatchCalculator  # Import your calculator function
from .helpers import find_by_entity_id, sanitize
from .event import RuneliteEventEntity, event_unique_id
from .sensors.account_base import AccountDataSensor
from .const import (
    COLLECTION_LOG_TABS,
    COMBAT_ACHIEVEMENT_TIERS,
    DIARY_TIERS,
    QUEST_STATES,
)

import voluptuous as vol

_LOGGER = logging.getLogger(__name__)

AVAILABLE_PATCH_TYPES = list(PATCH_TYPE_DATA.keys())
AVAILABLE_CROP_TYPES = list(CROP_TYPE_DATA.keys())



# Define the input schema for the set_patch_completion service.
# Extra fields are allowed: each sensor only reads the fields it knows, and a field from a newer
# plugin must not make the whole set_multi_entity_data batch fail on an older integration.
SET_ENTITY_DATA_SCHEMA = vol.Schema(
    {
        vol.Required("entity_id"): cv.entity_id,
        vol.Optional("completion_time"): cv.datetime,
        vol.Optional("status"): cv.string,
        vol.Optional("crop_type"): cv.string,
        # Item id of the crop (icon), and one entry per patch location, sent by the plugin.
        vol.Optional("crop_item_id"): vol.Coerce(int),
        vol.Optional("patches"): [vol.Schema({
            vol.Required("name"): cv.string,
            vol.Optional("crop"): cv.string,
            vol.Optional("item_id"): vol.Coerce(int),
            vol.Optional("state"): cv.string,
            vol.Optional("stage"): vol.Coerce(int),
            vol.Optional("stages"): vol.Coerce(int),
            vol.Optional("completion_time"): vol.Any(None, "", cv.datetime),
        }, extra=vol.ALLOW_EXTRA)],
        vol.Optional("patch_type"): cv.string,
        # Farming sends -1..1; the last quest sensor sends a state name.
        vol.Optional("state"): vol.Any(
            vol.All(int, vol.Range(min=-1, max=1)),
            vol.In(["NOT_STARTED", "IN_PROGRESS", "FINISHED", "UNKNOWN", "NONE"]),
        ),
        vol.Optional("farming_tick_offset"): vol.All(
            int, vol.Range(min=-30, max=30)
        ),
        vol.Optional("current_status_effects"): vol.All([{
            vol.Required("name"): str,
            vol.Required("number"): int,
            vol.Required("time"): str
        }]),
        vol.Optional("current_health"): vol.All(int, vol.Range(min=0, max=200)),
        vol.Optional("current_prayer"): vol.All(int, vol.Range(min=0, max=99)),
        vol.Optional("max_health"): vol.All(int, vol.Range(min=0, max=200)),
        vol.Optional("max_prayer"): vol.All(int, vol.Range(min=0, max=99)),
        vol.Optional("current_run_energy"): vol.All(int, vol.Range(min=0, max=100)),
        vol.Optional("current_special_attack"): vol.All(int, vol.Range(min=0, max=100)),
        vol.Optional("seconds"): vol.All(int, vol.Range(min=0, max=20000)),
        vol.Optional("ticks"): vol.All(int, vol.Range(min=0, max=20000)),
        vol.Optional("is_online"): cv.boolean,
        vol.Optional("world"): cv.string,
        vol.Optional("virtual_level"): vol.All(int, vol.Range(min=-100, max=200)),
        vol.Optional("xp"): vol.All(int, vol.Range(min=0, max=5000000000)),
        vol.Optional("level"): vol.All(int, vol.Range(min=1, max=200)),
        vol.Optional("task"): cv.string,
        vol.Optional("remaining_amount"): vol.All(int, vol.Range(min=0)),
        vol.Optional("initial_amount"): vol.All(int, vol.Range(min=0)),
        vol.Optional("task_location"): cv.string,
        vol.Optional("streak"): vol.All(int, vol.Range(min=0)),
        vol.Optional("points"): vol.All(int, vol.Range(min=0)),
        # Last quest sensor.
        vol.Optional("quest"): cv.string,
        vol.Optional("stage"): vol.All(int, vol.Range(min=0)),
        vol.Optional("quest_points"): vol.All(int, vol.Range(min=0)),
        vol.Optional("completed"): vol.All(int, vol.Range(min=0)),
        vol.Optional("total"): vol.All(int, vol.Range(min=0)),
        vol.Optional("activity"): cv.string,
        # Miscellania sensors. Times are sent empty when they no longer apply.
        vol.Optional("coffer"): vol.All(int, vol.Range(min=0, max=7500000)),
        vol.Optional("approval"): vol.All(int, vol.Range(min=0, max=100)),
        vol.Optional("royal_trouble"): cv.boolean,
        vol.Optional("threshold"): vol.All(int, vol.Range(min=0)),
        vol.Optional("last_updated"): vol.Any("", cv.datetime),
        vol.Optional("last_visit"): vol.Any("", cv.datetime),
        vol.Optional("threshold_time"): vol.Any("", cv.datetime),
        vol.Optional("empty_time"): vol.Any("", cv.datetime),
        vol.Optional("spending_paused_time"): vol.Any("", cv.datetime),
    },
    extra=vol.ALLOW_EXTRA,
)

COLLECTION_LOG_NOTIFY_SCHEMA = vol.Schema({
    vol.Required("item_name"): cv.string,
})

# Optional so an older plugin build, which sends no data at all, keeps working.
IDLE_NOTIFY_SCHEMA = vol.Schema({
    vol.Optional("idle_ticks"): vol.All(int, vol.Range(min=0)),
})

SET_MULTI_ENTITY_DATA_SCHEMA = vol.Schema(
    {
        vol.Required("entities"): vol.All(
            [  # A list of dicts with the same schema as SET_ENTITY_DATA_SCHEMA
                SET_ENTITY_DATA_SCHEMA
            ]
        )
    }
)

# Sensors that were removed: inventory and equipment (not allowed on the Plugin Hub).
REMOVED_ENTITY_SUFFIXES = ("_inventory", "_equipment")

# ---------- Account progress (sent by the plugin, read from the game) ----------

_COUNT = vol.All(vol.Coerce(int), vol.Range(min=0))

SET_QUESTS_SCHEMA = vol.Schema({
    vol.Optional("username"): cv.string,
    vol.Optional("quest_points"): _COUNT,
    vol.Optional("quest_points_total"): _COUNT,
    vol.Optional("quests"): [vol.Schema({
        vol.Required("name"): cv.string,
        vol.Required("state"): vol.All(cv.string, vol.Upper, vol.In(QUEST_STATES)),
        vol.Optional("quest_points"): _COUNT,
        vol.Optional("members"): cv.boolean,
        vol.Optional("type"): cv.string,
    }, extra=vol.ALLOW_EXTRA)],
    # True (default): the list is the full quest list. False: only update the quests sent.
    vol.Optional("replace", default=True): cv.boolean,
})

SET_ACHIEVEMENT_DIARIES_SCHEMA = vol.Schema({
    vol.Optional("username"): cv.string,
    vol.Required("diaries"): [vol.Schema({
        vol.Required("area"): cv.string,
        vol.Required("tier"): vol.All(cv.string, vol.Lower, vol.In(DIARY_TIERS)),
        vol.Required("complete"): cv.boolean,
        vol.Optional("tasks_completed"): _COUNT,
        vol.Optional("tasks_total"): _COUNT,
    })],
})

SET_COMBAT_ACHIEVEMENTS_SCHEMA = vol.Schema({
    vol.Optional("username"): cv.string,
    vol.Optional("points"): _COUNT,
    vol.Optional("tiers"): [vol.Schema({
        vol.Required("tier"): vol.All(cv.string, vol.Lower, vol.In(COMBAT_ACHIEVEMENT_TIERS)),
        vol.Optional("completed"): _COUNT,
        vol.Optional("total"): _COUNT,
        vol.Optional("points_required"): _COUNT,
    })],
    vol.Optional("completed_tasks"): [cv.string],
})

COLLECTION_LOG_ITEM_SCHEMA = vol.Schema({
    vol.Required("id"): vol.Coerce(int),
    vol.Optional("name"): cv.string,
    vol.Optional("quantity", default=1): _COUNT,
})

SET_COLLECTION_LOG_SCHEMA = vol.Schema({
    vol.Optional("username"): cv.string,
    # Totals for the whole log, as shown at the top of the collection log.
    vol.Optional("obtained"): _COUNT,
    vol.Optional("total"): _COUNT,
    # Optional page data for one tab; pages are merged by name.
    vol.Optional("tab"): vol.In(COLLECTION_LOG_TABS),
    vol.Optional("pages"): [vol.Schema({
        vol.Required("name"): cv.string,
        vol.Optional("obtained"): _COUNT,
        vol.Optional("total"): _COUNT,
        vol.Optional("kill_count"): _COUNT,
        vol.Optional("kill_count_name"): cv.string,
        vol.Optional("items"): [COLLECTION_LOG_ITEM_SCHEMA],
        vol.Optional("item_ids"): [vol.Coerce(int)],
    })],
    vol.Optional("replace", default=False): cv.boolean,
})

CALCULATE_FARMING_CONTRACT_SCHEMA = vol.Schema(
    {
        vol.Optional("username"): cv.string,
        vol.Optional("patch_type"): vol.In(AVAILABLE_PATCH_TYPES),
        vol.Optional("crop_type"): vol.In(AVAILABLE_CROP_TYPES),
    }
)

# Define the input schema for the calculate_completion_time service with options
CALCULATE_PATCH_OR_CROP_SCHEMA = vol.Schema(
    {
        vol.Optional("username"): cv.string,
        vol.Optional("patch_type"): vol.In(AVAILABLE_PATCH_TYPES),
        vol.Optional("crop_type"): vol.In(AVAILABLE_CROP_TYPES),
    }
)

# Define the input schema for the set_farming_tick_offset service
SET_FARMING_TICK_OFFSET_SCHEMA = vol.Schema(
    {
        vol.Optional("username"): cv.string,
        vol.Optional("farming_tick_offset"): vol.All(int, vol.Range(min=-30, max=30)),
    }
)

SET_PATCH_DIRECTLY_SCHEMA = vol.Schema(
    {
        vol.Optional("username"): cv.string
    }
)

MISCELLANIA_SET_COFFER_SCHEMA = vol.Schema(
    {
        vol.Optional("username"): cv.string,
        vol.Required("coffer"): vol.All(vol.Coerce(int), vol.Range(min=0, max=7500000)),
        # 0 picks the optimal amount for the Royal Trouble state.
        vol.Optional("threshold"): vol.All(vol.Coerce(int), vol.Range(min=0, max=7500000)),
        vol.Optional("royal_trouble"): cv.boolean,
    }
)

MISCELLANIA_SET_APPROVAL_SCHEMA = vol.Schema(
    {
        vol.Optional("username"): cv.string,
        vol.Required("approval"): vol.All(vol.Coerce(int), vol.Range(min=0, max=100)),
        vol.Optional("threshold"): vol.All(vol.Coerce(int), vol.Range(min=25, max=100)),
        vol.Optional("royal_trouble"): cv.boolean,
    }
)

SET_PATCH_WITH_CROP_SCHEMA = vol.Schema(
    {
        vol.Optional("username"): cv.string,
        vol.Optional("crop_type"): vol.In(AVAILABLE_CROP_TYPES),
    }
)


class RuneLiteFarmingServices:
    """Class to handle RuneLite Farming Services."""

    def __init__(self, hass: HomeAssistant, config_entry: ConfigEntry) -> None:
        """Initialize services."""
        self.hass = hass
        self.config_entry = config_entry
        self.farming_tick_offset = 0
        username = self.get_default_username()
        self.calculator = PatchCalculator(self.hass, username)
        self.setup_services()

    def setup_services(self):
        """Register the services in Home Assistant."""
        for patch_type, data in PATCH_TYPE_DATA.items():
            needs_crop = "global_cycles" not in data
            patch_schema = SET_PATCH_WITH_CROP_SCHEMA if needs_crop else SET_PATCH_DIRECTLY_SCHEMA

            patch_service_name = f"{patch_type}_patch"
            _LOGGER.debug(f"Registering service: {patch_service_name}, {data.get('has_farming_contract')}")
            self.hass.services.async_register(
                DOMAIN,
                patch_service_name,
                self._make_patch_handler(patch_type, is_contract=False, needs_crop=needs_crop),
                schema=patch_schema
            )

            if data.get("has_farming_contract"):
                contract_service_name = f"farming_contract_{patch_type}"
                _LOGGER.debug(f"Registering service: {contract_service_name}")
                self.hass.services.async_register(
                    DOMAIN,
                    contract_service_name,
                    self._make_patch_handler(patch_type, is_contract=True, needs_crop=needs_crop),
                    schema=patch_schema
                )
        
        for daily_sensor in DAILY_SENSORS:
            _LOGGER.debug(f"Registering daily service: {daily_sensor}")
            self.hass.services.async_register(
                DOMAIN,
                f"daily_reset_{daily_sensor}",
                self._make_daily_handler(daily_sensor, state=0),
                schema=SET_PATCH_DIRECTLY_SCHEMA
            )
            self.hass.services.async_register(
                DOMAIN,
                f"daily_done_{daily_sensor}",
                self._make_daily_handler(daily_sensor, state=1),
                schema=SET_PATCH_DIRECTLY_SCHEMA
            )
        
        coordinator = self.hass.data[DOMAIN][self.config_entry.entry_id]["coordinator"]
        if not coordinator or not coordinator.data:
            _LOGGER.error("No data available from coordinator")
            return
        
        self.hass.services.async_register(
            DOMAIN,
            "fetch_osrs_highscores",
            self.async_refetch_osrs_highscores ,
            schema=SET_PATCH_DIRECTLY_SCHEMA,
        )
        
        self.hass.services.async_register(
            DOMAIN, 
            "set_multi_entity_data", 
            self.async_set_multi_entity_data_service,
            schema=SET_MULTI_ENTITY_DATA_SCHEMA,
        )
        self.hass.services.async_register(
            DOMAIN, 
            "set_entity_data", 
            self.async_set_entity_data_service,
            schema=SET_ENTITY_DATA_SCHEMA,
        )
        self.hass.services.async_register(
            DOMAIN, 
            "calculate_patch_or_crop", 
            self.async_calculate_patch_or_crop_service,
            schema=CALCULATE_PATCH_OR_CROP_SCHEMA,
        )
        self.hass.services.async_register(
            DOMAIN, 
            "calculate_farming_contract", 
            self.async_calculate_farming_contract_service,
            schema=CALCULATE_PATCH_OR_CROP_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN, 
            "set_farming_tick_offset", 
            self.async_set_farming_tick_offset_service,
            schema=SET_FARMING_TICK_OFFSET_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN, 
            "reset_birdhouses", 
            self.async_reset_birdhouses_services,
            schema=SET_PATCH_DIRECTLY_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN, 
            "reset_big_compost",
            self.async_reset_big_compost_services, 
            schema=SET_PATCH_DIRECTLY_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN,
            "miscellania_visited",
            self.async_miscellania_visited_service,
            schema=SET_PATCH_DIRECTLY_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN,
            "miscellania_set_coffer",
            self.async_miscellania_set_coffer_service,
            schema=MISCELLANIA_SET_COFFER_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN,
            "miscellania_set_approval",
            self.async_miscellania_set_approval_service,
            schema=MISCELLANIA_SET_APPROVAL_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN, 
            "reset_all_dailies",
            self.async_reset_all_dailies_services, 
            schema=SET_PATCH_DIRECTLY_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_collection_log_notify",
            self.async_collection_log_notify_service,
            schema=COLLECTION_LOG_NOTIFY_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_combat_task_notify",
            self.async_combat_task_notify_service,
            schema=vol.Schema({
                vol.Required("task_name"): cv.string,
                vol.Optional("tier"): cv.string,  # Optional tier, defaults to "unknown"
            }),
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_achievement_diary_notify",
            self.async_achievement_diary_notify_service,
            schema=vol.Schema({
                vol.Required("task_name"): cv.string,
                vol.Required("tier"): cv.string,
            }),
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_quest_complete_notify",
            self.async_quest_complete_notify_service,
            schema=vol.Schema({
                vol.Required("quest"): cv.string,
                vol.Optional("quest_points"): int,
            }),
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_varbit_change_notify",
            self.async_varbit_change_service,
            schema=vol.Schema({
                vol.Required("varbit_id"): int,
                vol.Required("old_value"): int,
                vol.Required("new_value"): int,
            }),
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_gem_crab_hp_notify",
            self.async_gem_crab_hp_notify_service,
            schema=vol.Schema({
                vol.Optional("hp_percent"): int,
                vol.Optional("threshold"): int,
                vol.Optional("world"): int,
            }),
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_gem_crab_can_mine_notify",
            self.async_gem_crab_can_mine_notify_service,
            schema=vol.Schema({
                vol.Optional("world"): int,
            }),
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_idle_notify",
            self.async_idle_notify_service,
            schema=IDLE_NOTIFY_SCHEMA,
        )

        self.hass.services.async_register(
            DOMAIN,
            "trigger_active_notify",
            self.async_active_notify_service,
            schema=IDLE_NOTIFY_SCHEMA,
        )

        # Account progress, read from the game by the plugin.
        self.hass.services.async_register(
            DOMAIN, "set_quests", self.async_set_quests_service, schema=SET_QUESTS_SCHEMA,
        )
        self.hass.services.async_register(
            DOMAIN, "set_achievement_diaries", self.async_set_achievement_diaries_service,
            schema=SET_ACHIEVEMENT_DIARIES_SCHEMA,
        )
        self.hass.services.async_register(
            DOMAIN, "set_combat_achievements", self.async_set_combat_achievements_service,
            schema=SET_COMBAT_ACHIEVEMENTS_SCHEMA,
        )
        self.hass.services.async_register(
            DOMAIN, "set_collection_log", self.async_set_collection_log_service,
            schema=SET_COLLECTION_LOG_SCHEMA,
        )

    def get_default_username(self) -> str:
        """Get the default username from the config entry."""
        return self.config_entry.data.get("username", "").replace(" ", "_").lower()

    # ---------- account progress ----------

    def _account_sensor(self, service: ServiceCall, key: str):
        """Find an account-progress sensor by its key for the service's (or the default) username."""
        username = (service.data.get("username") or self.get_default_username()).replace(" ", "_").lower()
        unique_id = sanitize(f"runelite_{username}_{key}")
        for entry_data in self.hass.data.get(DOMAIN, {}).values():
            entity = entry_data.get("entities", {}).get(unique_id)
            if isinstance(entity, AccountDataSensor):
                return entity
        _LOGGER.warning("Sensor '%s' not found for username '%s'", key, username)
        return None

    @staticmethod
    def _payload(service: ServiceCall) -> dict:
        return {k: v for k, v in service.data.items() if k != "username"}

    async def async_set_quests_service(self, service: ServiceCall) -> None:
        sensor = self._account_sensor(service, "quests")
        if sensor:
            await sensor.update_data(self._payload(service))

    async def async_set_achievement_diaries_service(self, service: ServiceCall) -> None:
        sensor = self._account_sensor(service, "achievement_diaries")
        if sensor:
            await sensor.update_data(self._payload(service))

    async def async_set_combat_achievements_service(self, service: ServiceCall) -> None:
        sensor = self._account_sensor(service, "combat_achievements")
        if sensor:
            await sensor.update_data(self._payload(service))

    async def async_set_collection_log_service(self, service: ServiceCall) -> None:
        data = self._payload(service)
        tab = data.get("tab")
        if tab and ("pages" in data or data.get("replace")):
            tab_sensor = self._account_sensor(service, f"collection_log_{sanitize(tab)}")
            if tab_sensor:
                await tab_sensor.update_data({"pages": data.get("pages", []), "replace": data.get("replace", False)})

        summary = self._account_sensor(service, "collection_log")
        if not summary:
            return
        update = {k: data[k] for k in ("obtained", "total") if k in data}
        # Per-tab counts, from whatever pages each tab sensor has synced so far.
        tabs = {}
        for t in COLLECTION_LOG_TABS:
            tab_sensor = self._account_sensor(service, f"collection_log_{sanitize(t)}")
            if tab_sensor:
                tabs[t] = {
                    "obtained": tab_sensor.extra_state_attributes.get("obtained", 0),
                    "total": tab_sensor.extra_state_attributes.get("total", 0),
                    "pages_synced": tab_sensor.extra_state_attributes.get("pages_synced", 0),
                }
        update["tabs"] = tabs
        await summary.update_data(update)
    
    def _make_patch_handler(self, patch_type, is_contract, needs_crop):
        async def handler(service):
            username = service.data.get("username") or self.get_default_username()
            username = username.replace(" ", "_").lower()
            entity_id = (
                f"sensor.runelite_{username}_farming_contract"
                if is_contract else
                f"sensor.runelite_{username}_{patch_type}_patch"
            )
            crop_type = service.data.get("crop_type") if needs_crop else None
            update_data = self.calculator.calculate(
                patch_type=patch_type,
                crop_type=crop_type,
                status="in_progress"
            )
            if update_data is None:
                _LOGGER.warning("Could not calculate patch for %s.", patch_type)
                return
            # Planted by hand: the plugin's crop icon and per-location list no longer apply.
            update_data["crop_item_id"] = None
            if not is_contract:
                update_data["patches"] = None
            await self.async_update_entity_data(entity_id, update_data)
        return handler
    
    def _make_daily_handler(self, daily_sensor, state):
        async def handler(service):
            username = service.data.get("username") or self.get_default_username()
            username = username.replace(" ", "_").lower()
            entity_id = f"sensor.runelite_{username}_daily_{daily_sensor}"
            _LOGGER.debug(f"Resetting daily sensor '{entity_id}' for {username}.")

            update_data = {
                "state": state,
            }

            await self.async_update_entity_data(entity_id, update_data)
        return handler
    
    def _find_entity(self, entity_id: str):
        """Find one of this integration's entities by entity_id, the same way async_update_entity_data does."""
        object_id = entity_id.split(".", 1)[1] if "." in entity_id else entity_id
        for entry_data in self.hass.data.get(DOMAIN, {}).values():
            entities_map = entry_data.get("entities", {})
            for key in (object_id, entity_id, sanitize(entity_id)):
                if key in entities_map:
                    return entities_map[key]
            entity = find_by_entity_id(entities_map, entity_id)
            if entity is not None:
                return entity
        return None

    async def async_update_entity_data(self, entity_id: str, data: dict) -> None:
        """Set data for a specific entity."""
        # Plugin versions before 2026.12.13 still send these; the sensors were removed.
        if entity_id and entity_id.endswith(REMOVED_ENTITY_SUFFIXES):
            _LOGGER.debug("Ignoring data for removed sensor %s", entity_id)
            return
        integration_data = self.hass.data.get(DOMAIN, {})
        # Try to resolve entity by unique_id first (object_id without domain),
        # then by the provided entity_id. Also try a sanitized form of the id.
        lookup_keys = []
        if not entity_id:
            _LOGGER.warning("No entity_id provided to update_entity_data")
            return
        # If an entity_id like 'sensor.xxx' is provided, prefer the object id (after the dot)
        if "." in entity_id:
            object_id = entity_id.split(".", 1)[1]
            lookup_keys.append(object_id)
        # Try the original entity_id as a fallback
        lookup_keys.append(entity_id)
        # Also try a sanitized version of the object id (in case of case/space differences)
        try:
            lookup_keys.append(sanitize(entity_id))
        except Exception:
            pass

        for entry_id, entry_data in integration_data.items():
            entities_map = entry_data.get("entities", {})
            sensor_entity = None
            for key in lookup_keys:
                sensor_entity = entities_map.get(key)
                if sensor_entity is not None:
                    break
            if sensor_entity is None:
                sensor_entity = find_by_entity_id(entities_map, entity_id)
            # get instance of the sensor entity
            if isinstance(sensor_entity, (FarmingPatchTypeSensor, FarmingContractSensor, FarmingTickOffsetSensor, BirdhousesSensor, DailySensor, OsrsActivitySensor, OsrsSkillSensor, CompostBinSensor,
                                          PlayerRunEnergy, PlayerHealth, PlayerPrayer, PlayerSpecialAttack, PlayerStatusEffects, PlayerStatus, OsrsSkillSensor, AgressionSensor,
                                          SlayerTaskSensor, LastQuestSensor, CurrentActivitySensor,
                                          MiscellaniaCofferSensor, MiscellaniaApprovalSensor)):
                _LOGGER.debug(f"Updating entity '{entity_id}' (lookup keys: {lookup_keys}) with data: {data}")
                await sensor_entity.update_data(data)
                return
        _LOGGER.warning(f"Entity '{entity_id}' not found in the integration data.")

    async def async_set_multi_entity_data_service(self, service: ServiceCall) -> None:
        """Set data for multiple farming patch entities in one call."""
        entities_data = service.data.get("entities", [])
        _LOGGER.debug(f"Setting data for multiple entities: {entities_data}")
        
        for entity_data in entities_data:
            entity_id = entity_data.get("entity_id")
            if not entity_id:
                _LOGGER.error("Entity ID is required.", )
                continue  # Optionally raise/log error here

            update_data = {}
            for key, value in entity_data.items():
                if key == "entity_id":
                    continue
                update_data[key] = value

            await self.async_update_entity_data(entity_id, update_data)
        return

    async def async_set_entity_data_service(self, service: ServiceCall) -> None:
        """Set the completion time and/or status of a farming patch."""
        entity_id = service.data.get("entity_id")
        if not entity_id:
            _LOGGER.error("Entity ID is required.")
            return

        entity_data = service.data.copy()
        update_data = {}
        for key, value in entity_data.items():
            if key == "entity_id":
                continue
            update_data[key] = value

        await self.async_update_entity_data(entity_id, update_data)
        return
    
    async def async_calculate_patch_or_crop_service(self, service: ServiceCall) -> None:
        """Calculate and log the crop completion time."""
        username = None
        if service.data.get("username"): 
            username = service.data.get("username").replace(" ", "_").lower()
        else:
            username = self.get_default_username()
        crop_type = service.data.get("crop_type")
        patch_type = service.data.get("patch_type")
        entity_id = f"sensor.runelite_{username}_{patch_type}_patch"
        update_data = self.calculator.calculate(crop_type, patch_type, "in_progress")
        if(update_data is None):
            _LOGGER.warning("Could not calculate farming contract.")
            return
        await self.async_update_entity_data(entity_id, update_data)

    async def async_calculate_farming_contract_service(self, service: ServiceCall) -> None:
        """Set the farming contract to a patch/crop, calculate automatically."""
        username = None
        if service.data.get("username"): 
            username = service.data.get("username").replace(" ", "_").lower()
        else:
            username = self.get_default_username()

        entity_id = f"sensor.runelite_{username}_farming_contract"
        crop_type = service.data.get("crop_type")
        patch_type = service.data.get("patch_type")
        update_data = self.calculator.calculate(crop_type, patch_type, "in_progress")
        if(update_data is None):
            _LOGGER.warning("Could not calculate farming contract.")
            return
        update_data["crop_item_id"] = None
        await self.async_update_entity_data(entity_id, update_data)

    async def async_set_farming_tick_offset_service(self, service: ServiceCall) -> None:
        """Set the farming tick offset for the user."""
        username = None
        if service.data.get("username"): 
            username = service.data.get("username").replace(" ", "_").lower()
        else:
            username = self.get_default_username()
        entity_id = f"sensor.runelite_{username}_farming_tick_offset"
        update_data = {
            "farming_tick_offset": service.data.get("farming_tick_offset")
        }
        await self.async_update_entity_data(entity_id, update_data)

    async def async_reset_birdhouses_services(self, service: ServiceCall) -> None:
        """Reset the birdhouses."""
        username = None
        if service.data.get("username"): 
            username = service.data.get("username").replace(" ", "_").lower()
        else:
            username = self.get_default_username()

        entity_id = f"sensor.runelite_{username}_birdhouses"
        completion_time = datetime.now(timezone.utc) + timedelta(minutes=50)
        update_data = {
            "completion_time": completion_time,
            "status": "in_progress",
        }
        await self.async_update_entity_data(entity_id, update_data)

    def _miscellania_sensors(self, service: ServiceCall):
        username = (service.data.get("username") or self.get_default_username()).replace(" ", "_").lower()
        coffer = self._find_entity(f"sensor.runelite_{username}_miscellania_coffer")
        approval = self._find_entity(f"sensor.runelite_{username}_miscellania_approval")
        if not isinstance(coffer, MiscellaniaCofferSensor) or not isinstance(approval, MiscellaniaApprovalSensor):
            _LOGGER.warning("Miscellania sensors not found for %s.", username)
            return None, None

        # Royal Trouble belongs to the account, so it applies to both sensors.
        if "royal_trouble" in service.data:
            coffer.set_royal_trouble(service.data["royal_trouble"])
            approval.set_royal_trouble(service.data["royal_trouble"])
        return coffer, approval

    async def async_miscellania_visited_service(self, service: ServiceCall) -> None:
        coffer, _ = self._miscellania_sensors(service)
        if coffer:
            coffer.mark_visited()

    async def async_miscellania_set_coffer_service(self, service: ServiceCall) -> None:
        coffer, _ = self._miscellania_sensors(service)
        if coffer:
            coffer.set_coffer(service.data["coffer"], service.data.get("threshold"))

    async def async_miscellania_set_approval_service(self, service: ServiceCall) -> None:
        _, approval = self._miscellania_sensors(service)
        if approval:
            approval.set_approval(service.data["approval"], service.data.get("threshold"))

    async def async_reset_big_compost_services(self, service: ServiceCall) -> None:
        """Reset the big compost."""
        username = None
        if service.data.get("username"): 
            username = service.data.get("username").replace(" ", "_").lower()
        else:
            username = self.get_default_username()

        entity_id = f"sensor.runelite_{username}_compost_bin"
        completion_time = datetime.now(timezone.utc) + timedelta(minutes=90)
        update_data = {
            "completion_time": completion_time,
            "status": "in_progress",
        }
        await self.async_update_entity_data(entity_id, update_data)\
        
    async def async_reset_all_dailies_services(self, service: ServiceCall) -> None:
        """Reset all daily tasks."""
        username = None
        if service.data.get("username"): 
            username = service.data.get("username").replace(" ", "_").lower()
        else:
            username = self.get_default_username()

        integration_data = self.hass.data.get(DOMAIN, {})
        for entry_id, entry_data in integration_data.items():
            entities = entry_data.get("entities", {})
            for daily_sensor in DAILY_SENSORS:
                # sanitize the daily sensor name for unique_id
                entity_id = f"runelite_{username.lower()}_daily_{daily_sensor}"

                #  find the entity in the integration data
                sensor_entity = entities.get(entity_id)
                if isinstance(sensor_entity, DailySensor):
                    _LOGGER.debug(f"Resetting daily sensor '{entity_id}' for {username}.")
                    # Reset the daily sensor
                    update_data = {
                        "state": 0,
                    }
                    await sensor_entity.update_data(update_data)
                else:
                    _LOGGER.warning(f"Daily sensor '{entity_id}' not found for {username}.")

    def _fire_event(self, name: str, entity_key: str, event_type: str, data: dict) -> None:
        """Fire the event on the bus and on the matching event entity."""
        self.hass.bus.async_fire(f"{DOMAIN}_{name}", data)

        unique_id = event_unique_id(self.get_default_username(), entity_key)
        for entry_data in self.hass.data.get(DOMAIN, {}).values():
            entity = entry_data.get("entities", {}).get(unique_id)
            if isinstance(entity, RuneliteEventEntity):
                entity.fire(event_type, data)
                return
        _LOGGER.warning(f"Event entity '{unique_id}' not found in the integration data.")

    async def async_collection_log_notify_service(self, service: ServiceCall) -> None:
        item_name = service.data["item_name"]
        _LOGGER.info(f"Firing collection_log_notify event for item: {item_name}")

        self._fire_event("collection_log_notify", "collection_log", "new_item", {
            "item_name": item_name,
        })

    async def async_combat_task_notify_service(self, service: ServiceCall) -> None:
        task_name = service.data["task_name"]
        tier = service.data.get("tier", "unknown")
        _LOGGER.info(f"Firing combat_task_notify event for task: {task_name}")

        self._fire_event("combat_task_notify", "combat_task", "completed", {
            "task_name": task_name,
            "tier": tier,
        })

    async def async_quest_complete_notify_service(self, service: ServiceCall) -> None:
        quest = service.data["quest"]
        quest_points = service.data.get("quest_points")
        _LOGGER.info(f"Firing quest_complete_notify event for quest: {quest}")

        self._fire_event("quest_complete_notify", "quest", "completed", {
            "quest": quest,
            "quest_points": quest_points,
        })

    async def async_achievement_diary_notify_service(self, service: ServiceCall) -> None:
        task_name = service.data["task_name"]
        tier = service.data.get("tier")
        _LOGGER.info(f"Firing achievement_diary_notify event for task: {task_name}")

        self._fire_event("achievement_diary_notify", "achievement_diary", "completed", {
            "task_name": task_name,
            "tier": tier,
        })

    async def async_varbit_change_service(self, service: ServiceCall) -> None:
        varbit_id = service.data["varbit_id"]
        old_value = service.data.get("old_value")
        new_value = service.data.get("new_value")
        _LOGGER.info(f"Firing varbit_change_notify event for varbit: {varbit_id}")

        self._fire_event("varbit_change_notify", "varbit", "changed", {
            "varbit_id": varbit_id,
            "old_value": old_value,
            "new_value": new_value,
        })

    async def async_gem_crab_hp_notify_service(self, service: ServiceCall) -> None:
        hp_percent = service.data.get("hp_percent")
        _LOGGER.info("Firing gem crab hp notify event (hp_percent=%s)", hp_percent)

        self._fire_event("gem_crab_hp_notify", "gem_crab", "hp_threshold", {
            "hp_percent": hp_percent,
            "threshold": service.data.get("threshold"),
            "world": service.data.get("world"),
        })

    async def async_gem_crab_can_mine_notify_service(self, service: ServiceCall) -> None:
        world = service.data.get("world")
        _LOGGER.info("Firing gem crab can mine notify event (world=%s)", world)

        self._fire_event("gem_crab_can_mine_notify", "gem_crab", "can_mine", {
            "world": world,
        })

    async def async_idle_notify_service(self, service: ServiceCall) -> None:
        idle_ticks = service.data.get("idle_ticks")
        _LOGGER.info("Firing player idle notify event (idle_ticks=%s)", idle_ticks)

        self._fire_event("idle_notify", "idle", "idle", {
            "idle_ticks": idle_ticks,
        })

    async def async_active_notify_service(self, service: ServiceCall) -> None:
        idle_ticks = service.data.get("idle_ticks")
        _LOGGER.info("Firing player active notify event (idle_ticks=%s)", idle_ticks)

        self._fire_event("active_notify", "idle", "active", {
            "idle_ticks": idle_ticks,
        })

    async def async_refetch_osrs_highscores(self, service: ServiceCall) -> None:
        """Reset the birdhouses."""
        username = None
        if service.data.get("username"): 
            username = service.data.get("username").replace(" ", "_").lower()
        else:
            username = self.get_default_username()

        if not username:
            _LOGGER.error("Username is required to fetch OSRS highscores.")
            return
        
        # get config entry based on username
        config_entry = self.hass.config_entries.async_entries(DOMAIN)
        config_entry = next((entry for entry in config_entry if entry.data.get("username", "") == username), None)
        _LOGGER.debug("Config entry found: %s", config_entry)

        if not config_entry:
            _LOGGER.error("No config entry found for username: %s", username)
            return

        coordinator = self.hass.data[DOMAIN][config_entry.entry_id]["coordinator"]
        if not coordinator or not coordinator.data:
            _LOGGER.error("No data available from coordinator")
            return
        
        await coordinator.async_request_refresh()

@callback
def async_register_services(hass: HomeAssistant, config_entry: ConfigEntry) -> None:
    """Register the RuneLite Farming services."""
    RuneLiteFarmingServices(hass, config_entry)
