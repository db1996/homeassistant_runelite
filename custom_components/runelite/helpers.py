def find_by_entity_id(entities: dict, entity_id: str):
    """Find an entity by its current entity id, which can differ from its unique id."""
    return next((e for e in entities.values() if e.entity_id == entity_id), None)


def sanitize(text: str) -> str:
    """Sanitize the string for use in unique IDs."""
    # replace sensitive characters with underscores and convert to lowercase
    return text.replace(" ", "_").lower()
