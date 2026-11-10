import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api.js";
import { QuestionForm, type QuestionFormValues } from "../components/QuestionForm.js";

export function CreateQuestionPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const groupId = searchParams.get("groupId") ?? undefined;
  const [submitted, setSubmitted] = useState<{ status: string } | null>(null);

  const handleSubmit = async (values: QuestionFormValues) => {
    const { status } = await api.createQuestion({
      ...values,
      closesAt: new Date(values.closesAt).toISOString(),
      groupId,
    });
    setSubmitted({ status });
    setTimeout(() => navigate(groupId ? `/groups/${groupId}` : "/"), 1500);
  };

  if (submitted) {
    return (
      <div className="card">
        <p>
          {groupId ? (
            <>
              Thanks! Your question is <strong>live now</strong> in the group — no review needed for private
              group questions.
            </>
          ) : submitted.status === "OPEN" ? (
            <>
              Thanks! As a trusted asker, your question is <strong>live now</strong> — no review wait.
            </>
          ) : (
            <>
              Thanks! Your question is <strong>pending moderation</strong> and will appear in the feed once
              approved.
            </>
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>{groupId ? "Ask a question in this group" : "Ask a prediction question"}</h2>
      {!groupId && (
        <p className="muted-text" style={{ marginTop: -8 }}>
          This goes to the public feed. To ask something just for a private group instead, open that group and
          ask from there.
        </p>
      )}
      {groupId && (
        <p className="muted-text" style={{ marginTop: -8 }}>
          Any group member can ask — it goes live for the group straight away, with no admin or owner approval.
        </p>
      )}
      <QuestionForm
        submitLabel={groupId ? "Post question" : "Submit for review"}
        submittingLabel={groupId ? "Posting…" : "Submitting…"}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
