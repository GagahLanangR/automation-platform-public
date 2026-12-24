"""Worker runtime composition root."""

from __future__ import annotations

import logging

from worker_runtime.config import WorkerConfig
from worker_runtime.db_contract import DBContract
from worker_runtime.infra.supabase_client import create_supabase_client
from worker_runtime.repositories.parameter_repository import ParameterRepository
from worker_runtime.repositories.queue_repository import QueueRepository
from worker_runtime.repositories.result_repository import ResultRepository
from worker_runtime.repositories.scenario_repository import ScenarioRepository
from worker_runtime.services.pytest_invoker import PytestInvoker
from worker_runtime.services.result_parser import ResultParser
from worker_runtime.services.capture_artifact_service import CaptureArtifactService
from worker_runtime.services.artifact_manifest_service import ArtifactManifestService
from worker_runtime.services.project_test_data_resolver import ProjectTestDataRuntimeResolver
from worker_runtime.services.test_asset_provisioner import TestAssetProvisioner
from worker_runtime.services.runtime_input_builder import RuntimeInputBuilder
from worker_runtime.services.temp_excel_builder import TempExcelBuilder
from worker_runtime.worker.loop import WorkerLoop
from worker_runtime.worker.runner import WorkerRunner


def _setup_logging(level_name: str) -> None:
    log_level = getattr(logging, str(level_name).upper(), logging.INFO)
    logging.basicConfig(
        level=log_level,
        format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
    )


def main() -> int:
    try:
        config = WorkerConfig.from_env()
        _setup_logging(config.log_level)
        logger = logging.getLogger(__name__)
        contract = DBContract()
        supabase_client = create_supabase_client(config)

        queue_repository = QueueRepository(
            supabase_client=supabase_client,
            contract=contract,
            config=config,
        )
        scenario_repository = ScenarioRepository(
            supabase_client=supabase_client,
            contract=contract,
            project_test_data_resolver=ProjectTestDataRuntimeResolver(
                supabase_client=supabase_client,
                enabled=config.project_test_data_runtime_enabled,
            ),
        )
        parameter_repository = ParameterRepository(
            supabase_client=supabase_client,
            contract=contract,
        )
        result_repository = ResultRepository(
            supabase_client=supabase_client,
            contract=contract,
            config=config,
        )

        temp_excel_builder = TempExcelBuilder(config)
        runtime_input_builder = RuntimeInputBuilder(config, temp_excel_builder)
        test_asset_provisioner = TestAssetProvisioner(
            config=config,
            supabase_client=supabase_client,
            enabled=config.test_assets_runtime_enabled,
        )
        pytest_invoker = PytestInvoker(config)
        result_parser = ResultParser(contract)
        capture_artifact_service = CaptureArtifactService(config)
        artifact_manifest_service = ArtifactManifestService(
            config=config,
            supabase_client=supabase_client,
            contract=contract,
        )

        runner = WorkerRunner(
            config=config,
            scenario_repository=scenario_repository,
            parameter_repository=parameter_repository,
            result_repository=result_repository,
            runtime_input_builder=runtime_input_builder,
            test_asset_provisioner=test_asset_provisioner,
            pytest_invoker=pytest_invoker,
            result_parser=result_parser,
            queue_repository=queue_repository,
            capture_artifact_service=capture_artifact_service,
            artifact_manifest_service=artifact_manifest_service,
        )
        loop = WorkerLoop(
            config=config,
            queue_repository=queue_repository,
            runner=runner,
        )

        loop.run_forever()
        return 0

    except KeyboardInterrupt:
        logger = logging.getLogger(__name__)
        logger.info("Worker stopped by keyboard interrupt")
        return 0
    except Exception:
        logger = logging.getLogger(__name__)
        logger.exception("Worker failed during startup/runtime")
        return 1
