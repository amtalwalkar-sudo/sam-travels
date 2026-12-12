package `in`.samtravels.app

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class RoomFeatureBatchRollbackTest {
    @Test fun twoRecordBatchFailureRollsBackEveryWriteAcrossReopen() = runBlocking {
        assertBatchRollbackAcrossReopen("two-record", listOf("batch-two-first", "batch-two-second"))
    }

    @Test fun threeRecordBatchFailureRollsBackEveryWriteAcrossReopen() = runBlocking {
        assertBatchRollbackAcrossReopen(
            "three-record",
            listOf("batch-three-first", "batch-three-second", "batch-three-third"),
        )
    }

    private suspend fun assertBatchRollbackAcrossReopen(label: String, ids: List<String>) {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "feature-batch-rollback-$label.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var db = builder.build()
        val now = java.time.Instant.now().toString()
        val failingId = ids.last()
        val triggerName = "fail_feature_batch_${label.replace('-', '_')}"
        try {
            val records = JSONArray()
            val expectedRevisions = JSONObject()
            ids.forEachIndexed { index, id ->
                records.put(
                    JSONObject()
                        .put("id", id)
                        .put("schemaVersion", 1)
                        .put("createdAt", now)
                        .put("updatedAt", now)
                        .put("source", "android")
                        .put("revision", 1)
                        .put("data", JSONObject().put("schemaVersion", 1).put("ordinal", index + 1)),
                )
                expectedRevisions.put(id, -1)
            }
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER $triggerName BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$failingId' " +
                    "BEGIN SELECT RAISE(ABORT, 'injected_feature_batch_write_failure'); END",
            )

            val failure = runCatching {
                commitFeatureUpgradeBatch(db, records, JSONArray(), expectedRevisions)
            }.exceptionOrNull()
            assertTrue(
                "the injected $label write must be the failure",
                failure?.let { error ->
                    generateSequence(error) { it.cause }
                        .any { it.message?.contains("injected_feature_batch_write_failure") == true }
                } == true,
            )

            db.openHelper.writableDatabase.execSQL("DROP TRIGGER $triggerName")
            ids.forEach { id ->
                assertNull("failed $label batch must not retain $id", db.records().get(id))
            }

            db.close()
            db = builder.build()
            ids.forEach { id ->
                assertNull("failed $label batch must remain absent after reopen: $id", db.records().get(id))
            }
        } finally {
            db.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test fun financeSettlementLoanCloseAndLedgerAppendRollBackTogetherAcrossReopen() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "finance-settlement-batch-rollback.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var db = builder.build()
        val now = java.time.Instant.now().toString()
        val loanId = "feature:finance:loan:123e4567-e89b-42d3-a456-426614174000"
        val ledgerId = "feature:finance:payments:123e4567-e89b-42d3-a456-426614174000"
        val payment = JSONObject().put("kind", "payment").put("id", "payment-before-settlement")
            .put("commandId", "payment-before-settlement").put("loanId", loanId)
            .put("businessDate", "2026-11-01").put("amountPaise", 10000)
            .put("method", "upi").put("scheduleVersion", 1).put("allocations", JSONArray())
        val loanData = JSONObject().put("schemaVersion", 1).put("kind", "loan")
            .put("lifecycleState", "active")
        val ledgerData = JSONObject().put("schemaVersion", 1).put("loanId", loanId)
            .put("entries", JSONArray().put(payment))
        fun record(id: String, revision: Int, data: JSONObject) = JSONObject()
            .put("id", id).put("schemaVersion", 1).put("createdAt", now)
            .put("updatedAt", now).put("source", "android").put("revision", revision).put("data", data)
        try {
            db.records().put(StoredRecord(loanId, record(loanId, 1, loanData).toString(), 1, now))
            db.records().put(StoredRecord(ledgerId, record(ledgerId, 1, ledgerData).toString(), 1, now))
            val settlement = JSONObject().put("kind", "settlement").put("id", "settlement-room-rollback")
                .put("commandId", "settlement-room-rollback").put("loanId", loanId)
                .put("businessDate", "2026-11-01").put("amountPaise", 20000)
                .put("method", "bank_transfer").put("scheduleVersion", 1)
                .put("paidThroughInstallment", 1).put("status", "committed")
            val closedLoan = record(loanId, 2, JSONObject(loanData.toString()).put("lifecycleState", "closed"))
            val settledLedger = record(ledgerId, 2,
                JSONObject(ledgerData.toString()).put("entries", JSONArray().put(payment).put(settlement)))
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_finance_settlement BEFORE UPDATE ON records " +
                    "WHEN NEW.id = '$ledgerId' BEGIN SELECT RAISE(ABORT, 'injected_finance_settlement_failure'); END",
            )
            val failure = runCatching {
                commitFeatureUpgradeBatch(db, JSONArray().put(closedLoan).put(settledLedger), JSONArray(),
                    JSONObject().put(loanId, 1).put(ledgerId, 1))
            }.exceptionOrNull()
            assertTrue("settlement ledger write must fail after the Loan close write",
                failure?.let { error -> generateSequence(error) { it.cause }
                    .any { it.message?.contains("injected_finance_settlement_failure") == true } } == true)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_finance_settlement")
            fun assertOriginals() {
                assertTrue(JSONObject(db.records().get(loanId)!!.json).getJSONObject("data")
                    .getString("lifecycleState") == "active")
                val entries = JSONObject(db.records().get(ledgerId)!!.json).getJSONObject("data")
                    .getJSONArray("entries")
                assertTrue(entries.length() == 1)
                assertTrue(entries.getJSONObject(0).getString("kind") == "payment")
            }
            assertOriginals()
            db.close()
            db = builder.build()
            assertOriginals()
        } finally {
            db.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test fun financePrepaymentThreeRecordBatchRollsBackAcrossReopen() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val databaseName = "finance-prepayment-batch-rollback.db"
        context.deleteDatabase(databaseName)
        val builder = Room.databaseBuilder(context, LocalDatabase::class.java, databaseName)
            .addMigrations(LocalDatabase.MIGRATION_1_2, LocalDatabase.MIGRATION_2_3)
            .allowMainThreadQueries()
        var db = builder.build()
        val now = java.time.Instant.now().toString()
        val uuid = "123e4567-e89b-42d3-a456-426614174000"
        val loanId = "feature:finance:loan:$uuid"
        val ledgerId = "feature:finance:payments:$uuid"
        val stateId = "feature:finance:prepayments:$uuid"
        fun record(id: String, revision: Int, data: JSONObject) = JSONObject()
            .put("id", id).put("schemaVersion", 1).put("createdAt", now)
            .put("updatedAt", now).put("source", "android").put("revision", revision).put("data", data)
        try {
            val loanData = JSONObject().put("schemaVersion", 1).put("kind", "loan")
                .put("currentScheduleVersion", 1)
            db.records().put(StoredRecord(loanId, record(loanId, 1, loanData).toString(), 1, now))
            val nextLoan = record(loanId, 2, loanData)
            val ledger = record(ledgerId, 1,
                JSONObject().put("schemaVersion", 1).put("loanId", loanId).put("entries", JSONArray()))
            val state = record(stateId, 1, JSONObject().put("schemaVersion", 1)
                .put("kind", "loan-prepayment-state").put("loanId", loanId)
                .put("baseScheduleVersion", 1).put("currentScheduleVersion", 2)
                .put("revisions", JSONArray().put(JSONObject().put("version", 2)
                    .put("commandId", "prepayment-room-rollback").put("effectiveDate", "2026-01-20"))))
            db.openHelper.writableDatabase.execSQL(
                "CREATE TRIGGER fail_finance_prepayment BEFORE INSERT ON records " +
                    "WHEN NEW.id = '$stateId' BEGIN SELECT RAISE(ABORT, 'injected_finance_prepayment_failure'); END",
            )
            val failure = runCatching {
                commitFeatureUpgradeBatch(db, JSONArray().put(nextLoan).put(ledger).put(state), JSONArray(),
                    JSONObject().put(loanId, 1).put(ledgerId, -1).put(stateId, -1))
            }.exceptionOrNull()
            assertTrue("prepayment state write must fail after Loan and ledger writes",
                failure?.let { error -> generateSequence(error) { it.cause }
                    .any { it.message?.contains("injected_finance_prepayment_failure") == true } } == true)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER fail_finance_prepayment")
            fun assertOriginals() {
                assertTrue(JSONObject(db.records().get(loanId)!!.json).getInt("revision") == 1)
                assertNull("failed prepayment must not leave its ledger", db.records().get(ledgerId))
                assertNull("failed prepayment must not leave its state", db.records().get(stateId))
            }
            assertOriginals()
            db.close()
            db = builder.build()
            assertOriginals()
        } finally {
            db.close()
            context.deleteDatabase(databaseName)
        }
    }

}
