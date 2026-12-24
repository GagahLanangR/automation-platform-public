import logging
import os
import sys
from datetime import datetime


def get_logger(test_name, log_level=logging.INFO):
    """
    Create logger per test execution
    """
    logger = logging.getLogger(test_name)
    logger.setLevel(log_level)

    # Prevent duplicate handlers if logger is already initialized
    if logger.hasHandlers():
        return logger

    os.makedirs("reports/logs", exist_ok=True)

    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    log_file = f"reports/logs/{test_name}_{timestamp}.log"

    formatter = logging.Formatter(
        "%(asctime)s - %(levelname)s - %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S"
    )

    # File Handler
    file_handler = logging.FileHandler(log_file)
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)

    # Console Handler (StreamHandler)
    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setFormatter(formatter)
    logger.addHandler(console_handler)

    return logger
