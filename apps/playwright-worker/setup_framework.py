import os

structure = [
    "core",
    "fixtures",
    "config",
    "test_data/democorp_web",
    "test_data/cms_portal",
    "projects/democorp_web/pages",
    "projects/democorp_web/tests",
    "projects/cms_portal/pages",
    "projects/cms_portal/tests",
    "projects/landing_page/pages",
    "projects/landing_page/tests",
    "reports/html",
    "reports/screenshots",
    ".github/workflows"
]

files = [
    "core/base_page.py",
    "core/config_loader.py",
    "core/excel_reader.py",
    "core/credential_manager.py",
    "core/logger.py",
    "fixtures/conftest.py",
    "config/demo.yaml",
    "config/production.yaml",
    "projects/democorp_web/pages/login_page.py",
    "projects/democorp_web/tests/test_login.py",
    "pytest.ini",
    "requirements.txt",
    "README.md",
    ".env.example",
    ".gitignore",
    ".github/workflows/ci.yml"
]

# Create folders
for folder in structure:
    os.makedirs(folder, exist_ok=True)

# Create files
for file in files:
    with open(file, "w") as f:
        f.write("")

print("✅ Automation framework structure created successfully!")
