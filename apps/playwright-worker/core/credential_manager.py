import os
from dotenv import load_dotenv

load_dotenv()


class CredentialManager:

    @staticmethod
    def get_username(env):
        if env == "demo":
            return os.getenv("USERNAME_DEMO")
        elif env == "production":
            return os.getenv("USERNAME_PROD")

    @staticmethod
    def get_password(env):
        if env == "demo":
            return os.getenv("PASSWORD_DEMO")
        elif env == "production":
            return os.getenv("PASSWORD_PROD")

    @staticmethod
    def get_api_token():
        return os.getenv("API_TOKEN")
