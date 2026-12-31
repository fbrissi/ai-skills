import json
from urllib.parse import urlencode
from urllib.request import urlopen


def get_json(url: str, params: dict[str, str], timeout: int) -> dict:
    with urlopen(f"{url}?{urlencode(params)}", timeout=timeout / 1000) as response:
        return json.load(response)
