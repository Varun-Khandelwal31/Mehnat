import { addDaysPlainDate, todayIST } from './date.js';
import { commitBatchCorrection, commitPayment, commitWorkEntry, createEmptyDiary } from './ledger.js';
import type { DiaryState } from './schemas.js';

/**
 * Generates an isolated fictional sample diary for demonstration and exploration
 * when the user enables "Try sample diary" mode. Never mixed with personal records.
 */
export function createSampleDiary(sessionDateIST: string = todayIST()): DiaryState {
  let diary = createEmptyDiary('sample');

  const d5 = addDaysPlainDate(sessionDateIST, -5);
  const d3 = addDaysPlainDate(sessionDateIST, -3);
  const d1 = addDaysPlainDate(sessionDateIST, -1);
  const tomorrow = addDaysPlainDate(sessionDateIST, 1);

  // Sample Contractor 1: Sunita Garments (multiple batches, one correction, partial payment, pending promise)
  const w1 = commitWorkEntry(diary, {
    idempotencyKey: 'sample_work_sunita_1',
    contractorName: 'सुनीता गारमेंट्स (नमूना)',
    batchLabel: 'कुर्ती सिलाई बैच #1',
    workDate: d5,
    quantity: 100,
    ratePaise: 300, // ₹3.00 per piece -> ₹300
    rateUnit: 'piece',
    initialPaidPaise: 20000, // ₹200 received
    sourceTranscript: 'नमूना एंट्री: सुनीता गारमेंट्स के 100 पीस, 3 रुपये प्रति पीस।',
  });
  if (w1.ok) {
    diary = w1.diary;
    const sunitaId = w1.contractor.id;

    // Sample Contractor 1 second batch (dozen rate)
    const w2 = commitWorkEntry(diary, {
      idempotencyKey: 'sample_work_sunita_2',
      contractorId: sunitaId,
      contractorName: w1.contractor.name,
      batchLabel: 'दुपट्टा तुरपाई बैच #2',
      workDate: d1,
      quantity: 24,
      ratePaise: 3600, // ₹36 per dozen -> ₹72
      rateUnit: 'dozen',
      initialPaidPaise: 0,
      promise: {
        promisedAmountPaise: 17200,
        dueDate: tomorrow,
        note: 'नमूना वादा: कल शाम तक',
      },
      sourceTranscript: 'नमूना एंट्री: 24 पीस, 36 रुपये दर्जन, बाकी कल देंगे।',
    });
    if (w2.ok) {
      diary = w2.diary;
      // Record a correction on batch 1 to demonstrate correction history
      const cor = commitBatchCorrection(diary, {
        idempotencyKey: 'sample_cor_sunita_1',
        targetBatchId: w1.batch.id,
        quantity: 110, // ₹330
        reason: 'गिनती सुधार (नमूना)',
        sourceTranscript: '100 नहीं, 110 पीस थे।',
      });
      if (cor.ok) diary = cor.diary;
    }
  }

  // Sample Contractor 2: Kanhaiya Traders (settled batch + returned pieces needing clarification)
  const w3 = commitWorkEntry(diary, {
    idempotencyKey: 'sample_work_kanhaiya_1',
    contractorName: 'कन्हैया ट्रेडर्स (नमूना)',
    batchLabel: 'बच्चों की फ्रॉक बैच #1',
    workDate: d3,
    quantity: 60,
    ratePaise: 500, // ₹5 per piece -> ₹300
    rateUnit: 'piece',
    initialPaidPaise: 15000,
    returnedPieces: 4,
    returnNote: '4 पीस में सिलाई दोबारा देखनी है (वापसी जांच)',
    sourceTranscript: 'नमूना एंट्री: कन्हैया ट्रेडर्स को 60 पीस दिए, 5 रुपये पीस, 4 पीस वापस आए।',
  });
  if (w3.ok) {
    diary = w3.diary;
    const pay = commitPayment(diary, {
      idempotencyKey: 'sample_pay_kanhaiya_1',
      contractorId: w3.contractor.id,
      paymentDate: d1,
      amountPaise: 15000,
      allocations: [{ batchId: w3.batch.id, amountPaise: 15000 }],
      note: 'बाकी भुगतान मिला (नमूना)',
    });
    if (pay.ok) diary = pay.diary;
  }

  return {
    ...diary,
    mode: 'sample',
  };
}
