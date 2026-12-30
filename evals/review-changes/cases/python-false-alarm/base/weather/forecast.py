from weather.http import get_json

FORECAST_URL = "https://forecast.example.com/v1/daily"


def daily_forecast(city: str) -> dict:
    return get_json(FORECAST_URL, {"city": city}, timeout=3000)
