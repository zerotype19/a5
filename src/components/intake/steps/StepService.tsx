"use client";

import { useEffect, useId, useRef, useState } from "react";
import { SERVICES } from "@config/services";
import type { ServiceId } from "@config/services";
import styles from "../intake.module.css";
import type { FieldErrors } from "../validation";
import type { ProjectIntakeState } from "../types";

type Props = {
  state: ProjectIntakeState;
  errors: FieldErrors;
  onSelectService: (serviceId: ServiceId) => void;
  onSelectNotSure: () => void;
};

export function StepService({
  state,
  errors,
  onSelectService,
  onSelectNotSure,
}: Props) {
  const errorId = "service-error";
  const choicesId = useId();
  const selectedService = state.serviceSelectionStatus === "SELECTED"
    ? SERVICES.find((service) => service.id === state.serviceId)
    : undefined;
  const selectionLabel = selectedService?.name ??
    (state.serviceSelectionStatus === "NOT_SURE" ? "Not sure" : undefined);
  const [showChoices, setShowChoices] = useState(!selectionLabel);
  const choicesVisible = !selectionLabel || showChoices;
  const changeButtonRef = useRef<HTMLButtonElement>(null);
  const focusAfterSelection = useRef(false);

  useEffect(() => {
    if (!choicesVisible && focusAfterSelection.current) {
      focusAfterSelection.current = false;
      // The selected choice is now hidden. Keep keyboard focus on its visible
      // edit control; the next Tab reaches ZIP without opening a mobile keyboard.
      changeButtonRef.current?.focus();
    }
  }, [choicesVisible]);

  function selectService(serviceId: ServiceId | null) {
    focusAfterSelection.current = true;
    setShowChoices(false);
    if (serviceId) onSelectService(serviceId);
    else onSelectNotSure();
  }

  return (
    <fieldset className={styles.panel} aria-describedby={errors.serviceSelectionStatus || errors.serviceId ? errorId : undefined}>
      <legend className={styles.stepTitle}>What can we help with?</legend>
      {selectionLabel && (
        <div className={styles.selectedService}>
          <strong>{selectionLabel}</strong>
          <button
            type="button"
            className={styles.changeService}
            ref={changeButtonRef}
            aria-expanded={choicesVisible}
            aria-controls={choicesId}
            onClick={() => setShowChoices((visible) => !visible)}
          >
            {choicesVisible ? "Hide services" : "Change service"}
          </button>
        </div>
      )}
      <p className={styles.stepHint} hidden={!choicesVisible}>
        You don&apos;t need to know the right trade. Pick a service, or choose
        Not sure and describe what is happening.
      </p>

      {(errors.serviceSelectionStatus || errors.serviceId) && (
        <p id={errorId} className={styles.error} role="alert">
          {errors.serviceSelectionStatus || errors.serviceId}
        </p>
      )}

      <div className={styles.choiceGrid} id={choicesId} hidden={!choicesVisible}>
        <button
          type="button"
          className={`${state.serviceSelectionStatus === "NOT_SURE" ? styles.choiceSelected : styles.choice} ${styles.unsureFull}`}
          aria-pressed={state.serviceSelectionStatus === "NOT_SURE"}
          data-cta="intake-service-not-sure"
          onClick={() => selectService(null)}
        >
          <span>
            <span className={styles.choiceTitle}>Not sure</span>
            <span className={styles.choiceBody}>
              Just tell us what is happening — we will help from there.
            </span>
          </span>
        </button>
        {SERVICES.map((service) => {
          const selected =
            state.serviceSelectionStatus === "SELECTED" &&
            state.serviceId === service.id;
          return (
            <button
              key={service.id}
              type="button"
              className={selected ? styles.choiceSelected : styles.choice}
              aria-pressed={selected}
              data-cta={`intake-service-${service.id}`}
              onClick={() => selectService(service.id)}
            >
              <span className={styles.choiceTitle}>{service.name}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
