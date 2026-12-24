def filter_test_data(data_rows, modul, config):

    filtered = []

    current_browser = config["browser"]["name"]
    current_env = config["environment"]

    for data in data_rows:

        if data.get("modul") != modul:
            continue

        if data.get("browser") and data["browser"] != current_browser:
            continue

        if data.get("env") and data["env"] != current_env:
            continue

        filtered.append(data)

    return filtered
