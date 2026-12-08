package `in`.samtravels.app

import android.content.Context
import androidx.room.Room

/** Keeps test overlays on an isolated Room file while production always uses sam-travels.db. */
internal object DriverOverlayDatabaseFactory {
    @Volatile var databaseNameOverrideForTests: String? = null

    fun open(context: Context, databaseNameOverride: String? = databaseNameOverrideForTests): LocalDatabase =
        Room.databaseBuilder(
            context.applicationContext,
            LocalDatabase::class.java,
            databaseNameOverride ?: "sam-travels.db",
        ).addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .enableMultiInstanceInvalidation()
            .build()
}
