package `in`.samtravels.app

import org.jetbrains.kotlin.cli.jvm.compiler.EnvironmentConfigFiles
import org.jetbrains.kotlin.cli.jvm.compiler.KotlinCoreEnvironment
import org.jetbrains.kotlin.com.intellij.openapi.util.Disposer
import org.jetbrains.kotlin.config.CompilerConfiguration
import org.jetbrains.kotlin.psi.KtAnnotationEntry
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtFile
import org.jetbrains.kotlin.psi.KtPsiFactory
import org.jetbrains.kotlin.psi.KtTreeVisitorVoid
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Kotlin compiler PSI-backed ownership checks. These tests inspect Kotlin syntax
 * trees, not source text, so comments and string literals cannot spoof or evade
 * the persistence-call checks.
 */
class KotlinArchitectureBoundaryTest {
    private fun <T> withParsed(source: String, inspect: (KtFile) -> T): T {
        val disposable = Disposer.newDisposable()
        try {
            val environment = KotlinCoreEnvironment.createForProduction(
                disposable,
                CompilerConfiguration(),
                EnvironmentConfigFiles.JVM_CONFIG_FILES,
            )
            val file = KtPsiFactory(environment.project).createFile("ArchitectureFixture.kt", source)
            return inspect(file)
        } finally {
            Disposer.dispose(disposable)
        }
    }

    private fun callNames(file: KtFile): List<String> {
        val names = mutableListOf<String>()
        file.accept(object : KtTreeVisitorVoid() {
            override fun visitCallExpression(expression: KtCallExpression) {
                expression.calleeExpression?.text?.let(names::add)
                super.visitCallExpression(expression)
            }
        })
        return names
    }

    @Test
    fun kotlinPsiFindsRoomDaoCallsButIgnoresCommentsAndStrings() {
        withParsed(
            """
            // database.records()
            val note = "database.logBookEvents()"
            fun read(database: LocalDatabase) = database.records().list()
            """.trimIndent(),
        ) { file ->
            assertEquals(listOf("records", "list"), callNames(file))
        }
    }

    private val approvedRoomGateways = setOf(
        "android/app/src/main/java/in/samtravels/app/LocalDatabase.kt",
        "android/app/src/main/java/in/samtravels/app/DriverWorkflowStore.kt",
        "android/app/src/main/java/in/samtravels/app/DriverWorkflowIdentity.kt",
        "android/app/src/main/java/in/samtravels/app/DriverWorkflowOutbox.kt",
        "android/app/src/main/java/in/samtravels/app/OperationalConflictStore.kt",
        "android/app/src/main/java/in/samtravels/app/DriverCancellationFeeStore.kt",
        "android/app/src/main/java/in/samtravels/app/DriverFinancialContinuationStore.kt",
        "android/app/src/main/java/in/samtravels/app/WorkDriverContextResolver.kt",
        "android/app/src/main/java/in/samtravels/app/RoomStorePlugin.kt",
        "android/app/src/main/java/in/samtravels/app/BackupPlugin.kt",
        "android/app/src/main/java/in/samtravels/app/DailyDropboxBackupWorker.kt",
        "android/app/src/main/java/in/samtravels/app/TimelineEnrichmentStore.kt",
        "android/app/src/main/java/in/samtravels/app/NativeBackupCoverage.kt",
        "android/app/src/main/java/in/samtravels/app/NativeFeatureBackupParticipants.kt",
        "android/app/src/main/java/in/samtravels/app/WorkDailyBusinessKilometreStore.kt",
    )

    private fun roomDaoViolations(source: String, relative: String): List<String> =
        withParsed(source) { file ->
            val violations = mutableListOf<String>()
            file.accept(object : KtTreeVisitorVoid() {
                override fun visitCallExpression(expression: KtCallExpression) {
                    val name = expression.calleeExpression?.text
                    if (name in setOf("records", "logBookEvents") && relative !in approvedRoomGateways) {
                        violations += "$relative: direct Room database accessor '$name' outside an approved gateway"
                    }
                    if (name in setOf("execSQL", "compileStatement", "rawQuery") && relative !in approvedRoomGateways) {
                        violations += "$relative: direct SQLite operation '$name' outside an approved gateway"
                    }
                    super.visitCallExpression(expression)
                }
            })
            violations
        }

    @Test
    fun authorizedGatewayFixtureAllowsRoomDaoCalls() {
        val source = """
            fun write(database: LocalDatabase, record: StoredRecord) {
                database.records().put(record)
                database.logBookEvents().clear()
                database.execSQL("DELETE FROM records")
            }
        """.trimIndent()
        assertTrue(roomDaoViolations(
            source,
            "android/app/src/main/java/in/samtravels/app/DriverWorkflowStore.kt",
        ).isEmpty())
    }

    @Test
    fun unauthorizedFixtureRejectsRoomReadsAndWrites() {
        val source = """
            fun write(database: LocalDatabase, record: StoredRecord) {
                database.records().put(record)
                database.records().remove(record.id)
                database.logBookEvents().clear()
                database.execSQL("DELETE FROM records")
            }
        """.trimIndent()
        assertEquals(
            listOf(
                "packages/application/src/unsafe.kt: direct Room database accessor 'records' outside an approved gateway",
                "packages/application/src/unsafe.kt: direct Room database accessor 'records' outside an approved gateway",
                "packages/application/src/unsafe.kt: direct Room database accessor 'logBookEvents' outside an approved gateway",
                "packages/application/src/unsafe.kt: direct SQLite operation 'execSQL' outside an approved gateway",
            ),
            roomDaoViolations(source, "packages/application/src/unsafe.kt"),
        )
    }

    @Test
    fun productionRoomDaoCallsStayInsideApprovedGateways() {
        val root = findRepositoryRoot()
        val violations = mutableListOf<String>()
        val sourceRoot = File(root, "android/app/src/main")
        sourceRoot.walkTopDown().filter { it.isFile && it.extension == "kt" }.forEach { source ->
            val relative = source.relativeTo(root).path.replace(File.separatorChar, '/')
            violations += roomDaoViolations(source.readText(), relative)
        }
        assertTrue(violations.joinToString("\n"), violations.isEmpty())
    }

    private fun findRepositoryRoot(): File {
        var candidate = File(System.getProperty("user.dir")).canonicalFile
        while (candidate.parentFile != null) {
            if (File(candidate, "docs/ARCHITECTURE_FOUNDATION_CONTRACT.md").isFile &&
                File(candidate, "android/app/src/main").isDirectory
            ) return candidate
            candidate = candidate.parentFile
        }
        error("Could not locate Sam Travels repository root from ${System.getProperty("user.dir")}")
    }
    @Test
    fun overlayLocationRequestLifecycleIsConfinedToMainThread() {
        val root = findRepositoryRoot()
        val service = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayService.kt").readText()
        assertTrue("Background callers must marshal location acquisition to main", service.contains(
            "if(Looper.myLooper()!=Looper.getMainLooper()){"
        ))
        assertTrue("Posted acquisition must not run after service destruction", service.contains(
            "main.post{if(!serviceDestroyed)acquireLocationOnMain(id,command,intent)}"
        ))
        assertTrue("Service teardown must be main-thread-owned", service.contains(
            "service_destroy_must_run_on_main_thread"
        ))
        assertTrue("Database completion must remain delegated to the executor", Regex(
            "private\\s+fun\\s+complete\\s*\\([^)]*\\)\\s*\\{\\s*executor\\.execute"
        ).containsMatchIn(service))

        val coordinator = File(root, "android/app/src/main/java/in/samtravels/app/DriverGpsAcquisitionCoordinator.kt").readText()
        assertTrue("Shared coordinator must register platform updates on the main looper", coordinator.contains(
            "source.requestLocationUpdates(provider, listener, Looper.getMainLooper())"
        ))
        assertTrue("Shared coordinator must unregister the active listener", coordinator.contains(
            "source.removeUpdates(listener)"
        ))
        assertTrue("Location completion must remain on main", coordinator.contains(
            "location_finish_must_run_on_main_thread"
        ))
        assertTrue("Coordinator must remove its timeout during cleanup", coordinator.contains(
            "main.removeCallbacks(timeout)"
        ))
        assertTrue("Coordinator must release the GPS wake lock during cleanup", coordinator.contains(
            "wakeLock.release()"
        ))
        assertTrue("Completed requests must retire from the shared request registry", coordinator.contains(
            "onFinished()"
        ))

        val plugin = File(root, "android/app/src/main/java/in/samtravels/app/DriverWorkflowPlugin.kt").readText()
        assertTrue("Plugin destruction must be main-thread-owned", plugin.contains(
            "plugin_destroy_must_run_on_main_thread"
        ))
        assertTrue("Plugin must not initialize an unused GPS coordinator during teardown", plugin.contains(
            "if(gpsCoordinatorDelegate.isInitialized())runCatching{gpsCoordinator.releaseAll()}"
        ))
        val pluginDestroy = plugin.substringAfter("override fun handleOnDestroy(){")
            .substringBefore("super.handleOnDestroy()")
        assertTrue("Plugin GPS requests must be released synchronously before executor shutdown",
            pluginDestroy.indexOf("gpsCoordinator.releaseAll()") in 0 until pluginDestroy.indexOf("executor.shutdown()"))
        assertTrue("Plugin database must remain open until GPS request cleanup completes",
            pluginDestroy.indexOf("gpsCoordinator.releaseAll()") in 0 until pluginDestroy.indexOf("db.close()"))

        val locationSource = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayRuntimeFactories.kt").readText()
        assertTrue("The platform adapter must forward the supplied main looper to LocationManager", locationSource.contains(
            "manager.requestLocationUpdates(provider, 0L, 0f, listener, looper)"
        ))
    }

    @Test
    fun financialPanelsDelegateDurableOperationsToSharedWorkflowEngine() {
        val root = findRepositoryRoot()
        val presentation = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayPresentation.kt").readText()
        val tripPanel = File(root, "android/app/src/main/java/in/samtravels/app/DriverTripFinancialPanel.kt").readText()
        val cancellationPanel = File(root, "android/app/src/main/java/in/samtravels/app/DriverCancellationFeePanel.kt").readText()
        val engine = File(root, "android/app/src/main/java/in/samtravels/app/DriverWorkflowEngine.kt").readText()

        assertTrue("Overlay presentation must depend on the shared workflow engine, not Room",
            presentation.contains("private val workflow: DriverWorkflowEngine") &&
                !presentation.contains("private val db: LocalDatabase"))
        listOf(tripPanel to "trip financials", cancellationPanel to "cancellation fee").forEach { (panel, label) ->
            assertTrue("$label panel must not own a Room database", !panel.contains("LocalDatabase"))
            assertTrue("$label panel must not call persistence stores", !panel.contains("DriverTripFinancialStore.") &&
                !panel.contains("DriverCancellationFeeStore.") && !panel.contains("NativeStartupRecovery.ensure"))
        }
        assertTrue("Trip financial draft writes must be exposed by the shared engine",
            engine.contains("fun updateTripFinancialDraft(") && tripPanel.contains("workflow.updateTripFinancialDraft("))
        assertTrue("Trip financial submission must be exposed by the shared engine",
            engine.contains("fun submitTripFinancials(") && tripPanel.contains("workflow.submitTripFinancials("))
        assertTrue("Cancellation fee draft writes must be exposed by the shared engine",
            engine.contains("fun updateCancellationFeeDraft(") && cancellationPanel.contains("workflow.updateCancellationFeeDraft("))
        assertTrue("Cancellation fee submission must be exposed by the shared engine",
            engine.contains("fun submitCancellationFee(") && cancellationPanel.contains("workflow.submitCancellationFee("))

        val service = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayService.kt").readText()
        assertTrue("Overlay service must not read cancellation-fee stores directly",
            !service.contains("DriverCancellationFeeStore."))
        assertTrue("Overlay service must not read completed-trip financial stores directly",
            !service.contains("DriverTripFinancialStore."))
        assertTrue("Shared engine must own durable financial obligation reads",
            engine.contains("fun pendingCancellationFeeObligation(") &&
                engine.contains("fun pendingTripFinancialObligations(") &&
                engine.contains("fun ensureCancellationFeeDraft(") &&
                engine.contains("fun ensureTripFinancialDraft("))

    }

    @Test
    fun overlayServiceDelegatesAllWindowAndViewOwnershipToPresentationAdapter() {
        val root = findRepositoryRoot()
        val source = File(root, "android/app/src/main/java/in/samtravels/app/DriverOverlayService.kt").readText()
        val forbiddenPresentationOwnership = listOf(
            "WindowManager",
            "android.view",
            "android.widget",
            "setOnTouchListener",
            "addView(",
            "removeView(",
            "LinearLayout(",
            "TextView(",
            "SeekBar(",
        )
        val violations = forbiddenPresentationOwnership.filter { source.contains(it) }
        assertTrue(
            "DriverOverlayService must delegate disposable overlay UI to DriverOverlayPresentation: $violations",
            violations.isEmpty(),
        )
        assertTrue(
            "Service must retain its presentation adapter boundary",
            source.contains("DriverOverlayPresentation(") || source.contains("DriverOverlayPresentation"),
        )
    }


    private fun importViolations(source: String, relative: String): List<String> =
        withParsed(source) { file ->
            val platformNeutral = relative.startsWith("packages/core/") ||
                relative.startsWith("packages/domain/") ||
                relative.startsWith("packages/application/") ||
                relative.startsWith("packages/presentation/")
            if (!platformNeutral) return@withParsed emptyList()
            file.importDirectives.mapNotNull { directive ->
                val imported = directive.importPath?.pathStr ?: return@mapNotNull null
                if (imported.startsWith("android.") ||
                    imported.startsWith("androidx.") ||
                    imported.startsWith("com.getcapacitor.") ||
                    imported.startsWith("com.dropbox.") ||
                    imported.startsWith("java.io.")
                ) "$relative: platform-neutral Kotlin imports forbidden platform dependency '$imported'" else null
            }
        }

    @Test
    fun platformNeutralKotlinFixtureRejectsAndroidRoomCapacitorAndIoImports() {
        val source = """
            package packages.application
            import androidx.room.Room
            import android.location.LocationManager
            import com.getcapacitor.Plugin
            import java.io.File
            class UnsafeAdapter
        """.trimIndent()
        assertEquals(
            listOf(
                "packages/application/src/Unsafe.kt: platform-neutral Kotlin imports forbidden platform dependency 'androidx.room.Room'",
                "packages/application/src/Unsafe.kt: platform-neutral Kotlin imports forbidden platform dependency 'android.location.LocationManager'",
                "packages/application/src/Unsafe.kt: platform-neutral Kotlin imports forbidden platform dependency 'com.getcapacitor.Plugin'",
                "packages/application/src/Unsafe.kt: platform-neutral Kotlin imports forbidden platform dependency 'java.io.File'",
            ),
            importViolations(source, "packages/application/src/Unsafe.kt"),
        )
    }

    @Test
    fun platformNeutralKotlinFixtureAllowsPureLanguageAndDomainImports() {
        val source = """
            package packages.domain
            import kotlin.time.Duration
            import java.time.Instant
            class DomainPolicy
        """.trimIndent()
        assertTrue(importViolations(source, "packages/domain/src/DomainPolicy.kt").isEmpty())
    }

    private fun declarationViolations(source: String, relative: String): List<String> =
        withParsed(source) { file ->
            val annotations = mutableSetOf<String>()
            file.accept(object : KtTreeVisitorVoid() {
                override fun visitAnnotationEntry(annotation: KtAnnotationEntry) {
                    annotation.typeReference?.text
                        ?.substringAfterLast('.')
                        ?.let(annotations::add)
                    super.visitAnnotationEntry(annotation)
                }
            })
            buildList {
                if (annotations.any { it in setOf("Entity", "Dao", "Database") } &&
                    !relative.endsWith("/LocalDatabase.kt")
                ) {
                    add("$relative: Room declarations must be centralized in LocalDatabase.kt")
                }
                if ("PluginMethod" in annotations && !relative.endsWith("Plugin.kt")) {
                    add("$relative: Capacitor bridge methods must be isolated in *Plugin.kt adapters")
                }
            }
        }

    @Test
    fun kotlinPsiRejectsRoomAndCapacitorDeclarationsOutsideAdapters() {
        val unsafe = """
            package sample
            import androidx.room.Entity
            import com.getcapacitor.PluginMethod
            @Entity data class Record(val id: String)
            @PluginMethod fun write() {}
        """.trimIndent()
        assertEquals(
            listOf(
                "packages/application/src/Record.kt: Room declarations must be centralized in LocalDatabase.kt",
                "packages/application/src/Record.kt: Capacitor bridge methods must be isolated in *Plugin.kt adapters",
            ),
            declarationViolations(unsafe, "packages/application/src/Record.kt"),
        )
        val roomOnly = """
            package sample
            import androidx.room.Entity
            @Entity data class Record(val id: String)
        """.trimIndent()
        val pluginOnly = """
            package sample
            import com.getcapacitor.PluginMethod
            @PluginMethod fun write() {}
        """.trimIndent()
        assertTrue(
            declarationViolations(
                roomOnly,
                "android/app/src/main/java/in/samtravels/app/LocalDatabase.kt",
            ).isEmpty(),
        )
        assertTrue(
            declarationViolations(
                pluginOnly,
                "android/app/src/main/java/in/samtravels/app/RecordPlugin.kt",
            ).isEmpty(),
        )
    }

    private fun dynamicLoadingViolations(source: String, relative: String): List<String> =
        withParsed(source) { file ->
            val calls = callNames(file)
            val imports = file.importDirectives.mapNotNull { it.importPath?.pathStr }
            if ("forName" in calls || imports.any { it.startsWith("java.lang.reflect.") } ||
                "DexClassLoader" in calls || imports.any { it.contains("DexClassLoader") }
            ) listOf(relative + ": reflection/dynamic loading bypasses static architecture enforcement")
            else emptyList()
        }

    @Test
    fun kotlinPsiRejectsReflectionAndDynamicClassLoading() {
        val unsafe = """
            package sample
            fun load(name: String) = Class.forName(name)
            fun loadDex(path: String) = dalvik.system.DexClassLoader(path, null, null, null)
        """.trimIndent()
        assertEquals(
            listOf("android/app/src/main/java/in/samtravels/app/Unsafe.kt: reflection/dynamic loading bypasses static architecture enforcement"),
            dynamicLoadingViolations(unsafe, "android/app/src/main/java/in/samtravels/app/Unsafe.kt"),
        )
        assertTrue(dynamicLoadingViolations("package sample\nclass Safe", "Safe.kt").isEmpty())
    }

    @Test
    fun productionKotlinSourcesRespectSharedFoundationBoundaries() {
        val root = findRepositoryRoot()
        val violations = mutableListOf<String>()
        val sourceRoots = listOf(
            File(root, "android/app/src/main"),
            File(root, "packages"),
        )
        sourceRoots.filter { it.exists() }.forEach { sourceRoot ->
            sourceRoot.walkTopDown().filter { it.isFile && it.extension == "kt" }.forEach { source ->
                val relative = source.relativeTo(root).path.replace(File.separatorChar, '/')
                val content = source.readText()
                violations += importViolations(content, relative)
                violations += declarationViolations(content, relative)
                violations += dynamicLoadingViolations(content, relative)
            }
        }
        assertTrue("Kotlin shared-foundation boundary violations:\\n" + violations.joinToString("\\n"), violations.isEmpty())
    }

}
