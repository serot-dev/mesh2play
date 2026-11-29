<?php
// Mesh2Play — developed by Serot.Dev — MIT License
declare(strict_types=1);

namespace Mesh2Play\Hub;

/**
 * Thrown inside a transaction when a conditional write lost a race (the data
 * changed after we read it). `Db::tx` runs the transaction again from the
 * start, so the decision is taken on fresh data.
 */
final class Retry extends \RuntimeException
{
}
